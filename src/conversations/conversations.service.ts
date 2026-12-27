import { Injectable, Logger } from '@nestjs/common';
import type {
  ConversationChannel,
  MessageRole,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Structured data extracted by AI at the end of a conversation so the company
 * can see what an anonymous or identified visitor was interested in.
 */
export interface ConversationInsightsInput {
  interestedTopic?: string | null;
  summary?: string | null;
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
}

/**
 * Shared database service for the `conversations` and `messages` tables.
 * Used by BOTH VoiceGateway and ChatService so DB queries are never duplicated.
 */
@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Step 1: Create a brand-new conversation row for a given channel (VOICE, CHAT, or HYBRID)
  async create(channel: ConversationChannel) {
    // Step 1.1: Skip DB write safely if DATABASE_URL is not configured yet
    if (!this.prisma.isConfigured()) return null;
    return this.prisma.conversation.create({
      data: { channel },
    });
  }

  // Step 2: Resume an existing conversation or create a new one, auto-upgrading channel to HYBRID
  async findOrCreate(
    conversationId: string | undefined,
    activeMode: 'VOICE' | 'CHAT',
    assistantId?: string,
  ) {
    // Step 2.1: Skip DB access if Postgres is not configured
    if (!this.prisma.isConfigured()) return null;

    // Step 2.2: If frontend sent an existing conversationId, look it up in PostgreSQL
    const cleanId = conversationId?.trim();
    if (cleanId) {
      const existing = await this.prisma.conversation.findUnique({
        where: { id: cleanId },
      });

      if (existing) {
        // Step 2.3: If visitor switched modes (CHAT -> VOICE or VOICE -> CHAT), upgrade to HYBRID
        const nextChannel: ConversationChannel =
          existing.channel === activeMode || existing.channel === 'HYBRID'
            ? existing.channel
            : 'HYBRID';

        // Step 2.4: Update channel and/or reactivate status if the conversation was previously ended
        if (
          nextChannel !== existing.channel ||
          existing.status !== 'ACTIVE'
        ) {
          return this.prisma.conversation.update({
            where: { id: existing.id },
            data: {
              channel: nextChannel,
              status: 'ACTIVE',
            },
          });
        }

        return existing;
      }
    }

    // Step 2.5: No valid existing conversation found -> create a new one in the current mode
    return this.prisma.conversation.create({
      data: {
        channel: activeMode,
        assistantId: assistantId ?? null,
      },
    });
  }

  // Step 3: Save a single USER or ASSISTANT message under a conversation
  async addMessage(conversationId: string, role: MessageRole, content: string) {
    if (!this.prisma.isConfigured()) return null;

    // Step 3.1: Trim whitespace and ignore empty transcripts/messages
    const cleaned = content.trim();
    if (!cleaned) return null;

    return this.prisma.message.create({
      data: {
        conversationId,
        role,
        content: cleaned,
      },
    });
  }

  // Step 4: Load the latest N messages in chronological order (oldest -> newest) for AI memory
  async getRecentMessages(conversationId: string, limit = 20) {
    if (!this.prisma.isConfigured()) return [];

    // Step 4.1: Query newest first with `take: limit`, then reverse so LLM reads in natural order
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.reverse();
  }

  // Step 5: Mark a conversation as ENDED with a timestamp when the visitor hangs up or leaves
  async markEnded(conversationId: string) {
    if (!this.prisma.isConfigured()) return null;

    try {
      return await this.prisma.conversation.update({
        where: { id: conversationId },
        data: {
          status: 'ENDED',
          endedAt: new Date(),
        },
      });
    } catch (err) {
      // Step 5.1: Log warning instead of crashing disconnect flow if row was deleted
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Could not mark conversation ${conversationId} ended: ${msg}`,
      );
      return null;
    }
  }

  // Step 6: Save AI-extracted topic, summary, and contact info without wiping existing values
  async saveInsights(
    conversationId: string,
    insights: ConversationInsightsInput,
  ) {
    if (!this.prisma.isConfigured()) return null;

    // Step 6.1: Fetch existing contact fields so a later null extraction never overwrites known info
    const existing = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        visitorName: true,
        visitorEmail: true,
        visitorPhone: true,
      },
    });
    if (!existing) return null;

    // Step 6.2: Merge newly extracted insights with existing visitor info
    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        interestedTopic: insights.interestedTopic?.trim() || undefined,
        summary: insights.summary?.trim() || undefined,
        visitorName:
          insights.visitorName?.trim() || existing.visitorName || undefined,
        visitorEmail:
          insights.visitorEmail?.trim() || existing.visitorEmail || undefined,
        visitorPhone:
          insights.visitorPhone?.trim() || existing.visitorPhone || undefined,
      },
    });
  }

  // Step 7: List recent conversations (newest first) with message & meeting counts for admin review
  async listRecent(limit = 50, assistantId?: string) {
    if (!this.prisma.isConfigured()) return [];

    // Step 7.1: Clamp limit between 1 and 100 to prevent heavy unbounded queries
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    return this.prisma.conversation.findMany({
      where: assistantId ? { assistantId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
      include: {
        _count: {
          select: { messages: true, meetings: true },
        },
      },
    });
  }

  // Step 8: Fetch one full conversation including all ordered messages and linked meetings
  async findById(id: string) {
    if (!this.prisma.isConfigured()) return null;

    return this.prisma.conversation.findUnique({
      where: { id },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
        meetings: { orderBy: { createdAt: 'desc' } },
      },
    });
  }
}
