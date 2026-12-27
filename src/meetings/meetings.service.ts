import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AssistantsService } from '../assistants/assistants.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { Assistant } from '../generated/prisma/client.js';
import { MeetingStatus } from '../generated/prisma/enums.js';
import { EmailDeliveryService } from '../mail/email-delivery.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateMeetingDto, UpdateMeetingDto } from './dto/meeting.dto.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DAY_INDEX_TO_CODE = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface AvailableSlot {
  startIso: string;
  label: string;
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

function parseMinutes(hhmm: string, fallback: number): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
  return h * 60 + m;
}

function format12Hour(totalMinutes: number): string {
  const hours24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, '0')} ${period}`;
}

@Injectable()
export class MeetingsService {
  private readonly logger = new Logger(MeetingsService.name);
  private readonly defaultTimezone: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversationsService: ConversationsService,
    private readonly assistantsService: AssistantsService,
    private readonly emailDelivery: EmailDeliveryService,
    configService: ConfigService,
  ) {
    this.defaultTimezone =
      configService.get<string>('COMPANY_TIMEZONE')?.trim() || 'Asia/Dhaka';
  }

  async getAvailableSlots(
    date: string,
    timeZone?: string,
    assistantOverride?: Assistant,
  ): Promise<{
    slots: AvailableSlot[];
    source: 'builtin' | 'paused';
    timeZone: string;
  }> {
    const cleanDate = date?.trim();
    if (!cleanDate || !ISO_DATE_REGEX.test(cleanDate)) {
      throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
    }

    const assistant =
      assistantOverride ?? (await this.assistantsService.resolveDefaultAssistant());
    const tz = timeZone?.trim() || assistant?.timezone || this.defaultTimezone;

    if (assistant && !assistant.bookingEnabled) {
      return { slots: [], source: 'paused', timeZone: tz };
    }

    const parsedDate = new Date(`${cleanDate}T00:00:00Z`);
    const dayCode = DAY_INDEX_TO_CODE[parsedDate.getUTCDay()];
    const allowedDays = assistant?.bookingDays ?? [
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
    ];
    if (!allowedDays.includes(dayCode)) {
      return { slots: [], source: 'builtin', timeZone: tz };
    }

    const startMins = parseMinutes(assistant?.bookingStartTime ?? '10:00', 600);
    const endMins = parseMinutes(assistant?.bookingEndTime ?? '18:00', 1080);
    const duration = assistant?.bookingDurationMinutes ?? 30;

    // Fetch already-booked active slots for this tenant on this date
    const booked = await this.prisma.meeting.findMany({
      where: {
        assistantId: assistant?.id ?? undefined,
        preferredDate: cleanDate,
        status: { not: MeetingStatus.CANCELLED },
      },
      select: { preferredTime: true },
    });
    const bookedSet = new Set(
      booked.map((b) => b.preferredTime.trim().toLowerCase()),
    );

    const slots: AvailableSlot[] = [];
    for (let cursor = startMins; cursor + duration <= endMins; cursor += duration) {
      const label = format12Hour(cursor);
      const hh = String(Math.floor(cursor / 60)).padStart(2, '0');
      const mm = String(cursor % 60).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;

      if (
        bookedSet.has(label.toLowerCase()) ||
        bookedSet.has(hhmm.toLowerCase())
      ) {
        continue;
      }

      slots.push({
        startIso: `${cleanDate}T${hhmm}:00.000Z`,
        label,
      });
    }

    return { slots, source: 'builtin', timeZone: tz };
  }

  async create(input: CreateMeetingDto, assistantOverride?: Assistant) {
    const clientName = input.clientName?.trim();
    const clientEmail = input.clientEmail?.trim().toLowerCase();
    const clientPhone = input.clientPhone?.trim() || null;
    const preferredDate = input.preferredDate?.trim();
    const preferredTime = input.preferredTime?.trim();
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

    const assistant =
      assistantOverride ??
      (await this.assistantsService.resolveByIdentifier(input.assistantKey));

    if (assistant && !assistant.bookingEnabled) {
      throw new BadRequestException(
        'Online meeting booking is currently paused for this company.',
      );
    }

    const timezone =
      input.timezone?.trim() || assistant?.timezone || this.defaultTimezone;
    const meetingLink = assistant?.staticMeetingUrl?.trim() || null;
    const status: MeetingStatus = meetingLink
      ? MeetingStatus.LINK_SENT
      : MeetingStatus.PENDING_LINK;

    // Atomic transaction prevents race-condition double-booking of the exact same slot
    const meeting = await this.prisma.$transaction(async (tx) => {
      const conflict = await tx.meeting.findFirst({
        where: {
          assistantId: assistant?.id ?? undefined,
          preferredDate,
          preferredTime,
          status: { not: MeetingStatus.CANCELLED },
        },
        select: { id: true },
      });

      if (conflict) {
        throw new ConflictException(
          'That time slot was just booked. Please select another available time.',
        );
      }

      let validConversationId: string | null = null;
      const rawConvId = input.conversationId?.trim();
      if (rawConvId) {
        const existing = await tx.conversation.findUnique({
          where: { id: rawConvId },
          select: { id: true },
        });
        validConversationId = existing?.id ?? null;
      }

      return tx.meeting.create({
        data: {
          assistantId: assistant?.id ?? null,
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
    });

    if (meeting.conversationId) {
      void this.conversationsService
        .saveInsights(meeting.conversationId, {
          visitorName: clientName,
          visitorEmail: clientEmail,
          visitorPhone: clientPhone,
          interestedTopic: 'Meeting / Consultation',
        })
        .catch(() => {});
    }

    // Dispatch white-label company-branded confirmation email + invite.ics (non-blocking on SMTP failure)
    if (assistant) {
      const emailResult = await this.emailDelivery.sendBookingConfirmation({
        assistant,
        recipientName: clientName,
        recipientEmail: clientEmail,
        topic,
        preferredDate,
        preferredTime,
        meetingLink,
        meetingUid: meeting.id,
      });
      this.logger.log(
        `Meeting ${meeting.id} saved & email dispatched (mode=${emailResult.modeUsed}, sent=${emailResult.sent})`,
      );
    }

    const clientPayload = this.toClientPayload(meeting, timezone);
    return { meeting, clientPayload };
  }

  async listRecent(limit = 50, assistantId?: string): Promise<ClientMeetingPayload[]> {
    if (!this.prisma.isConfigured()) return [];

    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await this.prisma.meeting.findMany({
      where: assistantId ? { assistantId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    });

    return rows.map((row) => this.toClientPayload(row, this.defaultTimezone));
  }

  async update(
    id: string,
    body: UpdateMeetingDto,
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
        row.status === MeetingStatus.LINK_SENT ||
        row.status === MeetingStatus.COMPLETED
          ? 'Confirmed'
          : 'Pending Link',
    };
  }
}
