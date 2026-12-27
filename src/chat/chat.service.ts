import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { ConversationInsightsService } from '../conversations/conversation-insights.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { Assistant } from '../generated/prisma/client.js';
import { buildTextChatSystemInstruction } from '../knowledge/company-knowledge.js';
import { SCHEDULE_MEETING_TOOL } from '../meetings/meeting-tool.js';
import type { CreateMeetingDto } from '../meetings/dto/meeting.dto.js';
import {
  MeetingsService,
  type ClientMeetingPayload,
} from '../meetings/meetings.service.js';
import { mapVoiceProviderError } from '../voice/voice-error.mapper.js';

const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
const MAX_CHAT_MESSAGE_LENGTH = 2000;
const BOOKING_INTENT_REGEX =
  /\b(book|schedule|appointment|meeting|discovery call|consultation|call slot)\b|মিটিং|বুক|সিডিউল|অ্যাপয়েন্টমেন্ট/i;

export interface ChatUiAction {
  type: 'SHOW_BOOKING_FORM';
  prefill?: {
    topic?: string;
    name?: string;
    email?: string;
  };
}

export interface ChatRequestInput {
  conversationId?: string;
  message: string;
}

export interface ChatResponsePayload {
  conversationId: string | null;
  channel: string;
  reply: string;
  bookedMeeting?: ClientMeetingPayload;
  uiAction?: ChatUiAction;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;

  constructor(
    configService: ConfigService,
    private readonly conversationsService: ConversationsService,
    private readonly insightsService: ConversationInsightsService,
    private readonly meetingsService: MeetingsService,
  ) {
    const apiKey = configService.get<string>('GEMINI_API_KEY')?.trim();
    this.model =
      configService.get<string>('GEMINI_CHAT_MODEL')?.trim() ||
      DEFAULT_CHAT_MODEL;

    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      this.ai = null;
    } else {
      this.ai = new GoogleGenAI({ apiKey });
    }
  }

  async sendMessage(
    input: ChatRequestInput,
    assistant?: Assistant,
  ): Promise<ChatResponsePayload> {
    if (!this.ai) {
      throw new ServiceUnavailableException(
        'Chat service is not configured: GEMINI_API_KEY is missing on the server.',
      );
    }

    const text = input.message?.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
    if (!text) {
      throw new BadRequestException('Message cannot be empty.');
    }

    const conversation = await this.conversationsService.findOrCreate(
      input.conversationId,
      'CHAT',
      assistant?.id,
    );
    const conversationId = conversation?.id ?? null;

    if (conversationId) {
      await this.conversationsService.addMessage(conversationId, 'USER', text);
    }

    const history = conversationId
      ? await this.conversationsService.getRecentMessages(conversationId, 20)
      : [];

    const contents =
      history.length > 0
        ? history.map((m) => ({
            role: m.role === 'USER' ? 'user' : 'model',
            parts: [{ text: m.content }],
          }))
        : [{ role: 'user', parts: [{ text }] }];

    const systemInstruction = assistant?.compiledPrompt?.trim()
      ? assistant.compiledPrompt.trim()
      : buildTextChatSystemInstruction();
    let reply = '';
    let bookedMeeting: ClientMeetingPayload | undefined;

    try {
      const response = await this.ai.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: [SCHEDULE_MEETING_TOOL] }],
        },
      });

      const functionCalls = response.functionCalls;
      if (functionCalls && functionCalls.length > 0) {
        const call = functionCalls[0];
        let toolResult: Record<string, unknown>;

        if (call.name === 'schedule_meeting') {
          try {
            const args = (call.args ?? {}) as Partial<CreateMeetingDto>;
            const { clientPayload } = await this.meetingsService.create(
              {
                conversationId: conversationId ?? undefined,
                clientName: String(args.clientName ?? ''),
                clientEmail: String(args.clientEmail ?? ''),
                clientPhone: args.clientPhone
                  ? String(args.clientPhone)
                  : undefined,
                preferredDate: String(args.preferredDate ?? ''),
                preferredTime: String(args.preferredTime ?? ''),
                timezone: args.timezone ? String(args.timezone) : undefined,
                topic: String(args.topic ?? ''),
                notes: args.notes ? String(args.notes) : undefined,
              },
              assistant,
            );
            bookedMeeting = clientPayload;
            toolResult = {
              ok: true,
              meeting: clientPayload,
              note: clientPayload.meetingLink
                ? 'Google Meet link generated and calendar invite emailed to attendee.'
                : 'Meeting saved; team will email the meeting link shortly.',
            };
          } catch (toolErr) {
            const errMsg =
              toolErr instanceof Error ? toolErr.message : String(toolErr);
            toolResult = { ok: false, error: errMsg };
          }
        } else {
          toolResult = { ok: false, error: `Unknown tool: ${call.name}` };
        }

        // Preserve raw model content (including Gemini 3/3.5 thoughtSignature on functionCall parts)
        const modelTurnContent = response.candidates?.[0]?.content ?? {
          role: 'model',
          parts: [{ functionCall: call }],
        };

        const followUp = await this.ai.models.generateContent({
          model: this.model,
          contents: [
            ...contents,
            modelTurnContent,
            {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    name: call.name ?? 'schedule_meeting',
                    response: toolResult,
                  },
                },
              ],
            },
          ],
          config: { systemInstruction },
        });

        reply =
          followUp.text?.trim() ||
          (bookedMeeting
            ? `Your meeting for ${bookedMeeting.date} at ${bookedMeeting.time} is confirmed!`
            : 'Could you please confirm a different date or time?');
      } else {
        reply =
          response.text?.trim() ||
          'Thanks for reaching out! Could you share a bit more about what you need help with?';
      }
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Gemini chat request failed (model=${this.model}): ${rawMessage}`,
      );
      const mapped = mapVoiceProviderError(rawMessage);
      throw new BadGatewayException(mapped.message);
    }

    if (conversationId) {
      await this.conversationsService.addMessage(
        conversationId,
        'ASSISTANT',
        reply,
      );

      void this.insightsService.extractAndSave(conversationId).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Async chat insight extraction failed: ${msg}`);
      });
    }

    const shouldOpenBookingForm =
      !bookedMeeting && BOOKING_INTENT_REGEX.test(text);
    const uiAction: ChatUiAction | undefined = shouldOpenBookingForm
      ? {
          type: 'SHOW_BOOKING_FORM',
          prefill: {
            topic: conversation?.interestedTopic || undefined,
            name: conversation?.visitorName || undefined,
            email: conversation?.visitorEmail || undefined,
          },
        }
      : undefined;

    return {
      conversationId,
      channel: conversation?.channel ?? 'CHAT',
      reply,
      ...(bookedMeeting ? { bookedMeeting } : {}),
      ...(uiAction ? { uiAction } : {}),
    };
  }

  async endChat(conversationId: string) {
    const cleanId = conversationId?.trim();
    if (!cleanId) return { ok: false };

    await this.conversationsService.markEnded(cleanId);
    void this.insightsService.extractAndSave(cleanId).catch(() => {});
    return { ok: true };
  }
}
