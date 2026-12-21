import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MeetingStatus } from '../generated/prisma/client.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  MEETING_LINK_PROVIDER,
  type AvailableSlot,
  type MeetingLinkProvider,
} from './providers/meeting-link-provider.interface.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface CreateMeetingInput {
  conversationId?: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  preferredDate: string;
  preferredTime: string;
  startIso?: string;
  timezone?: string;
  topic: string;
  notes?: string;
}

export interface ClientMeetingPayload {
  id: string;
  title: string;
  date: string;
  time: string;
  timezone?: string;
  attendeeEmail?: string;
  meetingLink?: string;
  status: 'Confirmed' | 'Pending Link';
}

@Injectable()
export class MeetingsService {
  private readonly logger = new Logger(MeetingsService.name);
  private readonly defaultTimezone: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversationsService: ConversationsService,
    @Inject(MEETING_LINK_PROVIDER)
    private readonly linkProvider: MeetingLinkProvider,
    configService: ConfigService,
  ) {
    this.defaultTimezone =
      configService.get<string>('COMPANY_TIMEZONE')?.trim() || 'Asia/Dhaka';
  }

  async getAvailableSlots(
    date: string,
    timeZone?: string,
  ): Promise<{ slots: AvailableSlot[]; source: 'calcom' | 'fallback'; timeZone: string }> {
    const cleanDate = date?.trim();
    if (!cleanDate || !ISO_DATE_REGEX.test(cleanDate)) {
      throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
    }

    const tz = timeZone?.trim() || this.defaultTimezone;
    if (this.linkProvider.getAvailableSlots) {
      return this.linkProvider.getAvailableSlots(cleanDate, tz);
    }
    return { slots: [], source: 'fallback', timeZone: tz };
  }

  async create(input: CreateMeetingInput) {
    const clientName = input.clientName?.trim();
    const clientEmail = input.clientEmail?.trim().toLowerCase();
    const clientPhone = input.clientPhone?.trim() || null;
    const preferredDate = input.preferredDate?.trim();
    const preferredTime = input.preferredTime?.trim();
    const timezone = input.timezone?.trim() || this.defaultTimezone;
    const topic = input.topic?.trim() || 'Discovery Call';
    const notes = input.notes?.trim() || null;

    if (!clientName) {
      throw new BadRequestException('Client name is required.');
    }
    if (!clientEmail || !EMAIL_REGEX.test(clientEmail)) {
      throw new BadRequestException('A valid client email is required.');
    }
    if (!preferredDate || !preferredTime) {
      throw new BadRequestException('Preferred date and time are required.');
    }

    let meetingLink: string | null = null;
    let status: MeetingStatus = 'PENDING_LINK';

    if (this.linkProvider.isConfigured()) {
      try {
        const result = await this.linkProvider.createMeetingLink({
          clientName,
          clientEmail,
          preferredDate,
          preferredTime,
          startIso: input.startIso?.trim() || undefined,
          timezone,
          topic,
          notes: notes ?? undefined,
        });
        meetingLink = result.meetingLink;
        status = result.status;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new BadRequestException(msg);
      }
    }

    let validConversationId: string | null = null;
    const rawConvId = input.conversationId?.trim();
    if (rawConvId && this.prisma.isConfigured()) {
      const existing = await this.prisma.conversation.findUnique({
        where: { id: rawConvId },
        select: { id: true },
      });
      validConversationId = existing?.id ?? null;
    }

    const meeting = await this.prisma.meeting.create({
      data: {
        conversationId: validConversationId,
        clientName,
        clientEmail,
        clientPhone,
        preferredDate,
        preferredTime,
        topic,
        notes,
        status,
        meetingLink,
      },
    });

    if (validConversationId) {
      void this.conversationsService
        .saveInsights(validConversationId, {
          visitorName: clientName,
          visitorEmail: clientEmail,
          visitorPhone: clientPhone,
          interestedTopic: 'Meeting / Consultation',
        })
        .catch(() => {});
    }

    this.logger.log(
      `Meeting saved (id=${meeting.id}, email=${clientEmail}, status=${meeting.status})`,
    );

    const clientPayload = this.toClientPayload(meeting, timezone);
    return { meeting, clientPayload };
  }

  async listRecent(limit = 50): Promise<ClientMeetingPayload[]> {
    if (!this.prisma.isConfigured()) return [];

    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await this.prisma.meeting.findMany({
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });

    return rows.map((row) => this.toClientPayload(row, this.defaultTimezone));
  }

  async update(
    id: string,
    body: { status?: MeetingStatus; meetingLink?: string },
  ): Promise<ClientMeetingPayload> {
    const existing = await this.prisma.meeting.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Meeting "${id}" not found.`);
    }

    const updated = await this.prisma.meeting.update({
      where: { id },
      data: {
        status: body.status ?? undefined,
        meetingLink: body.meetingLink?.trim() || undefined,
      },
    });

    return this.toClientPayload(updated, this.defaultTimezone);
  }

  private toClientPayload(
    row: {
      id: string;
      clientEmail: string;
      preferredDate: string;
      preferredTime: string;
      topic: string;
      status: MeetingStatus;
      meetingLink: string | null;
    },
    timezone: string,
  ): ClientMeetingPayload {
    return {
      id: row.id,
      title: row.topic,
      date: row.preferredDate,
      time: row.preferredTime,
      timezone,
      attendeeEmail: row.clientEmail,
      meetingLink: row.meetingLink ?? undefined,
      status:
        row.status === 'LINK_SENT' || row.status === 'COMPLETED'
          ? 'Confirmed'
          : 'Pending Link',
    };
  }
}
