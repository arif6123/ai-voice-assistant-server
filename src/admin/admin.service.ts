import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantCacheService } from '../assistants/tenant-cache.service.js';
import type { VoiceName } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AdminTenantSummary {
  id: string;
  companyName: string;
  ownerEmail: string;
  slug: string;
  voiceName: VoiceName;
  plan: 'Free Beta' | 'Starter' | 'Pro' | 'Business';
  billingCycle: 'Monthly' | 'Quarterly' | 'Yearly';
  voiceMinutesUsed: number;
  voiceMinutesLimit: number;
  chatMessagesUsed: number;
  chatMessagesLimit: number;
  meetingsBooked: number;
  status: 'Active' | 'Suspended';
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantCache: TenantCacheService,
  ) {}

  async listTenants(): Promise<AdminTenantSummary[]> {
    const assistants = await this.prisma.assistant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { email: true, isActive: true, role: true } },
        _count: { select: { conversations: true, meetings: true } },
      },
    });

    // Aggregate message counts per assistant in one query (no N+1)
    const msgCountsRaw = await this.prisma.message.groupBy({
      by: ['conversationId'],
      _count: { id: true },
    });
    const convAssistants = await this.prisma.conversation.findMany({
      where: { assistantId: { not: null } },
      select: { id: true, assistantId: true, channel: true },
    });

    const convToAssistant = new Map<string, string>();
    const voiceSessionsByAssistant = new Map<string, number>();
    for (const c of convAssistants) {
      if (!c.assistantId) continue;
      convToAssistant.set(c.id, c.assistantId);
      if (c.channel === 'VOICE' || c.channel === 'HYBRID') {
        voiceSessionsByAssistant.set(
          c.assistantId,
          (voiceSessionsByAssistant.get(c.assistantId) ?? 0) + 1,
        );
      }
    }

    const messagesByAssistant = new Map<string, number>();
    for (const row of msgCountsRaw) {
      const aId = convToAssistant.get(row.conversationId);
      if (!aId) continue;
      messagesByAssistant.set(
        aId,
        (messagesByAssistant.get(aId) ?? 0) + row._count.id,
      );
    }

    return assistants.map((a) => ({
      id: a.id,
      companyName: a.brandName,
      ownerEmail: a.user.email,
      slug: a.slug,
      voiceName: a.voiceName,
      plan: 'Free Beta',
      billingCycle: 'Monthly',
      voiceMinutesUsed: (voiceSessionsByAssistant.get(a.id) ?? 0) * 3,
      voiceMinutesLimit: 350,
      chatMessagesUsed: messagesByAssistant.get(a.id) ?? 0,
      chatMessagesLimit: 5000,
      meetingsBooked: a._count.meetings,
      status: a.isActive && a.user.isActive ? 'Active' : 'Suspended',
    }));
  }

  async setTenantStatus(
    assistantId: string,
    isActive: boolean,
  ): Promise<{ id: string; status: 'Active' | 'Suspended' }> {
    const existing = await this.prisma.assistant.findUnique({
      where: { id: assistantId },
      include: { user: { select: { id: true, role: true } } },
    });

    if (!existing) {
      throw new NotFoundException(`Tenant assistant "${assistantId}" not found.`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const assistant = await tx.assistant.update({
        where: { id: assistantId },
        data: { isActive },
      });

      // Suspend/reactivate customer user login too (never lock out ADMIN account)
      if (existing.user.role !== 'ADMIN') {
        await tx.user.update({
          where: { id: existing.user.id },
          data: { isActive },
        });
      }

      return assistant;
    });

    this.tenantCache.invalidate(updated);
    this.logger.log(
      `Admin set tenant ${assistantId} status to ${isActive ? 'Active' : 'Suspended'}`,
    );

    return {
      id: updated.id,
      status: updated.isActive ? 'Active' : 'Suspended',
    };
  }
}
