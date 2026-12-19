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
import { buildTextChatSystemInstruction } from '../knowledge/company-knowledge.js';
import { mapVoiceProviderError } from '../voice/voice-error.mapper.js';

const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
// Protects against huge pasted payloads inflating token bills
const MAX_CHAT_MESSAGE_LENGTH = 2000;

/** Request body expected by POST /api/chat */
export interface ChatRequestInput {
  conversationId?: string;
  message: string;
}

/** Response body returned by POST /api/chat so frontend can track conversationId & channel */
export interface ChatResponsePayload {
  conversationId: string | null;
  channel: string;
  reply: string;
}

/**
 * Handles text-based chat turns (without requiring a microphone or Live Audio billing)
 * and persists every message into the same hybrid Conversation thread as Voice.
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;

  // Step 1: Initialize a single reusable Gemini client for text chat
  constructor(
    configService: ConfigService,
    private readonly conversationsService: ConversationsService,
    private readonly insightsService: ConversationInsightsService,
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

  // Step 2: Process one visitor text message, save both turns to DB, and return AI reply
  async sendMessage(input: ChatRequestInput): Promise<ChatResponsePayload> {
    // Step 2.1: Fail cleanly with HTTP 503 if server API key is missing
    if (!this.ai) {
      throw new ServiceUnavailableException(
        'Chat service is not configured: GEMINI_API_KEY is missing on the server.',
      );
    }

    // Step 2.2: Validate and cap message length (HTTP 400 if empty)
    const text = input.message?.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
    if (!text) {
      throw new BadRequestException('Message cannot be empty.');
    }

    // Step 2.3: Resume existing conversation (upgrading VOICE -> HYBRID) or create a new CHAT one
    const conversation = await this.conversationsService.findOrCreate(
      input.conversationId,
      'CHAT',
    );
    const conversationId = conversation?.id ?? null;

    // Step 2.4: Save visitor message to `messages` table first
    if (conversationId) {
      await this.conversationsService.addMessage(conversationId, 'USER', text);
    }

    // Step 2.5: Load up to 20 recent messages (including any prior voice turns!) as Gemini history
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

    // Step 2.6: Generate text reply grounded in external company knowledge markdown
    let reply = '';
    try {
      const response = await this.ai.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction: buildTextChatSystemInstruction(),
        },
      });
      reply =
        response.text?.trim() ||
        'Thanks for reaching out! Could you share a bit more about what you need help with?';
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Gemini chat request failed (model=${this.model}): ${rawMessage}`,
      );
      const mapped = mapVoiceProviderError(rawMessage);
      throw new BadGatewayException(mapped.message);
    }

    // Step 2.7: Save assistant reply and trigger non-blocking background insight extraction
    if (conversationId) {
      await this.conversationsService.addMessage(
        conversationId,
        'ASSISTANT',
        reply,
      );

      // Runs in background so even if visitor closes tab immediately, topic & summary are captured
      void this.insightsService.extractAndSave(conversationId).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Async chat insight extraction failed: ${msg}`);
      });
    }

    return {
      conversationId,
      channel: conversation?.channel ?? 'CHAT',
      reply,
    };
  }

  // Step 3: Mark a text conversation ended (called via frontend sendBeacon on tab close)
  async endChat(conversationId: string) {
    const cleanId = conversationId?.trim();
    if (!cleanId) return { ok: false };

    await this.conversationsService.markEnded(cleanId);
    void this.insightsService.extractAndSave(cleanId).catch(() => {});
    return { ok: true };
  }
}
