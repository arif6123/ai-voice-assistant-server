import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import {
  ConversationsService,
  type ConversationInsightsInput,
} from './conversations.service.js';

// Cheap fast text model used only for background JSON extraction (never blocks live voice/chat)
const DEFAULT_INSIGHTS_MODEL = 'gemini-3.5-flash-lite';

// Fixed list of allowed topic labels so SQL GROUP BY / analytics stay clean and consistent
const ALLOWED_TOPICS = [
  'Web Development',
  'Mobile App',
  'E-commerce',
  'SEO',
  'Digital Marketing',
  'UI/UX Design',
  'AI Automation',
  'Cloud / DevOps',
  'Pricing / Quote',
  'Meeting / Consultation',
  'General Inquiry',
] as const;

/**
 * Background analyzer that reads saved messages of a conversation and extracts
 * `interestedTopic`, `summary`, and any contact info the visitor mentioned.
 */
@Injectable()
export class ConversationInsightsService {
  private readonly logger = new Logger(ConversationInsightsService.name);
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;

  // Step 1: Reuse a single Gemini client configured from environment variables
  constructor(
    configService: ConfigService,
    private readonly conversationsService: ConversationsService,
  ) {
    const apiKey = configService.get<string>('GEMINI_API_KEY')?.trim();
    this.model =
      configService.get<string>('GEMINI_CHAT_MODEL')?.trim() ||
      DEFAULT_INSIGHTS_MODEL;

    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      this.ai = null;
    } else {
      this.ai = new GoogleGenAI({ apiKey });
    }
  }

  // Step 2: Analyze a conversation's transcript and store structured JSON insights in PostgreSQL
  async extractAndSave(conversationId: string): Promise<void> {
    if (!this.ai) return;

    // Step 2.1: Load up to 30 recent messages and skip if the visitor never actually said anything
    const messages = await this.conversationsService.getRecentMessages(
      conversationId,
      30,
    );
    const hasUserMessage = messages.some((m) => m.role === 'USER');
    if (!hasUserMessage) return;

    // Step 2.2: Format the DB rows into a readable dialogue transcript for the LLM
    const transcript = messages
      .map((m) => `${m.role === 'USER' ? 'Visitor' : 'Assistant'}: ${m.content}`)
      .join('\n');

    // Step 2.3: Instruct Gemini to return strict JSON using only our ALLOWED_TOPICS labels
    const prompt = `Analyze this company receptionist conversation and return ONLY valid JSON with these exact keys:
- "interestedTopic": choose ONE best matching label from: ${ALLOWED_TOPICS.join(', ')}
- "summary": concise 1-2 sentence summary in English of what the visitor wanted or asked about
- "visitorName": string or null (only if explicitly stated by the visitor)
- "visitorEmail": string or null (only if explicitly stated by the visitor)
- "visitorPhone": string or null (only if explicitly stated by the visitor)

Conversation:
${transcript}`;

    try {
      // Step 2.4: Request JSON-mode output with low temperature (0.1) for deterministic extraction
      const response = await this.ai.models.generateContent({
        model: this.model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) return;

      // Step 2.5: Parse JSON and persist insights onto the Conversation row
      const parsed = JSON.parse(rawText) as ConversationInsightsInput;
      await this.conversationsService.saveInsights(conversationId, {
        interestedTopic: parsed.interestedTopic ?? null,
        summary: parsed.summary ?? null,
        visitorName: parsed.visitorName ?? null,
        visitorEmail: parsed.visitorEmail ?? null,
        visitorPhone: parsed.visitorPhone ?? null,
      });

      this.logger.log(
        `Saved insights for conversation ${conversationId} (topic=${parsed.interestedTopic ?? 'none'})`,
      );
    } catch (err) {
      // Step 2.6: Never throw — insight extraction is best-effort background work
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Failed to extract insights for conversation ${conversationId}: ${msg}`,
      );
    }
  }
}
