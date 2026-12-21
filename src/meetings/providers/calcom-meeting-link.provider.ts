import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AvailableSlot,
  CreateMeetingLinkInput,
  CreateMeetingLinkResult,
  MeetingLinkProvider,
} from './meeting-link-provider.interface.js';

const CALCOM_API_BASE = 'https://api.cal.com/v2';
const CALCOM_SLOTS_VERSION = '2024-09-04';
const CALCOM_API_VERSION = '2024-08-13';

/**
 * Converts a local date ("YYYY-MM-DD") + 24h time ("HH:mm") in an IANA timezone
 * (e.g. "Asia/Dhaka") into an exact UTC ISO-8601 timestamp ("YYYY-MM-DDTHH:mm:00.000Z")
 * required by Cal.com API v2 without external timezone libraries.
 */
function localDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour, minute] = timeStr.split(':').map(Number);

  // Step 1: Start with a UTC guess using the same wall-clock digits
  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Step 2: Format that UTC instant in the target timezone to measure the offset
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcGuessMs));

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const tzAsUtcMs = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );

  // Step 3: Subtract the timezone offset to get the exact UTC instant
  const offsetMs = tzAsUtcMs - utcGuessMs;
  return new Date(utcGuessMs - offsetMs).toISOString();
}

interface CalcomBookingResponse {
  status?: string;
  data?: {
    id?: number | string;
    uid?: string;
    meetingUrl?: string;
    location?: string;
    references?: Array<{ meetingUrl?: string }>;
  };
  error?: {
    message?: string;
    code?: string;
  };
  message?: string;
}

/**
 * Cal.com API v2 adapter implementing `MeetingLinkProvider`.
 * Creates a real booking on your Cal.com event type -> auto-generates a Google Meet
 * link, adds it to your Google Calendar, and emails the calendar invite to the visitor.
 */
@Injectable()
export class CalcomMeetingLinkProvider implements MeetingLinkProvider {
  private readonly logger = new Logger(CalcomMeetingLinkProvider.name);
  readonly name = 'calcom';
  private readonly apiKey: string | null;
  private readonly eventTypeId: number | null;

  // Step 1: Read CAL_API_KEY and numeric CAL_EVENT_TYPE_ID from environment
  constructor(configService: ConfigService) {
    const key = configService.get<string>('CAL_API_KEY')?.trim();
    const rawEventId = Number(configService.get('CAL_EVENT_TYPE_ID'));

    this.apiKey = key && key !== 'cal_live_your_key_here' ? key : null;
    this.eventTypeId =
      Number.isInteger(rawEventId) && rawEventId > 0 ? rawEventId : null;
  }

  isConfigured(): boolean {
    return this.apiKey !== null && this.eventTypeId !== null;
  }

  // Step 1.5: Fetch real available slots from Cal.com v2 for a given YYYY-MM-DD date
  async getAvailableSlots(
    date: string,
    timeZone: string,
  ): Promise<{ slots: AvailableSlot[]; source: 'calcom' | 'fallback'; timeZone: string }> {
    if (!this.isConfigured() || !this.apiKey || !this.eventTypeId) {
      return {
        slots: this.buildFallbackSlots(date, timeZone),
        source: 'fallback',
        timeZone,
      };
    }

    const startWindow = `${date}T00:00:00.000Z`;
    const nextDayDate = new Date(`${date}T00:00:00.000Z`);
    nextDayDate.setUTCDate(nextDayDate.getUTCDate() + 1);
    const endWindow = `${nextDayDate.toISOString().slice(0, 10)}T23:59:59.000Z`;

    const url = new URL(`${CALCOM_API_BASE}/slots`);
    url.searchParams.set('eventTypeId', String(this.eventTypeId));
    url.searchParams.set('start', startWindow);
    url.searchParams.set('end', endWindow);
    url.searchParams.set('timeZone', timeZone);

    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'cal-api-version': CALCOM_SLOTS_VERSION,
        },
      });

      if (!res.ok) {
        this.logger.warn(`Cal.com slots request failed (HTTP ${res.status})`);
        return {
          slots: this.buildFallbackSlots(date, timeZone),
          source: 'fallback',
          timeZone,
        };
      }

      const payload = (await res.json()) as {
        data?: Record<string, Array<{ start?: string; time?: string }>>;
      };
      const rawDaySlots = payload.data?.[date] ?? [];
      const slots: AvailableSlot[] = [];

      for (const item of rawDaySlots) {
        const iso = item.start || item.time;
        if (!iso) continue;
        slots.push({
          startIso: iso,
          label: this.formatTimeLabel(iso, timeZone),
        });
      }

      return { slots, source: 'calcom', timeZone };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Cal.com slots error: ${msg}`);
      return {
        slots: this.buildFallbackSlots(date, timeZone),
        source: 'fallback',
        timeZone,
      };
    }
  }

  // Step 2: Create a Cal.com booking and extract the auto-generated Google Meet URL
  async createMeetingLink(
    input: CreateMeetingLinkInput,
  ): Promise<CreateMeetingLinkResult> {
    if (!this.isConfigured()) {
      return { meetingLink: null, status: 'PENDING_LINK' };
    }

    const startIso =
      input.startIso?.trim() ||
      localDateTimeToUtcIso(
        input.preferredDate,
        input.preferredTime,
        input.timezone,
      );

    const payload = {
      start: startIso,
      eventTypeId: this.eventTypeId,
      attendee: {
        name: input.clientName,
        email: input.clientEmail,
        timeZone: input.timezone,
        language: 'en',
      },
      metadata: {
        topic: input.topic,
        ...(input.notes ? { notes: input.notes } : {}),
      },
    };

    // Step 2.3: POST to Cal.com API v2 /bookings
    const res = await fetch(`${CALCOM_API_BASE}/bookings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'cal-api-version': CALCOM_API_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const body = (await res.json().catch(() => null)) as
      | CalcomBookingResponse
      | null;

    // Step 2.4: Surface availability/validation errors clearly so AI asks for another slot
    if (!res.ok) {
      const reason =
        body?.error?.message ||
        body?.message ||
        `Cal.com booking failed (HTTP ${res.status})`;
      this.logger.warn(`Cal.com booking rejected: ${reason}`);
      throw new Error(reason);
    }

    // Step 2.5: Extract the generated Google Meet link from Cal.com's response
    const meetingUrl =
      body?.data?.meetingUrl ||
      body?.data?.references?.find((ref) => ref.meetingUrl)?.meetingUrl ||
      (typeof body?.data?.location === 'string' &&
      body.data.location.startsWith('http')
        ? body.data.location
        : null);

    this.logger.log(
      `Cal.com booking created (uid=${body?.data?.uid ?? 'unknown'}, meetLink=${meetingUrl ? 'yes' : 'no'})`,
    );

    return {
      meetingLink: meetingUrl,
      status: 'LINK_SENT',
      externalBookingId: body?.data?.uid ?? String(body?.data?.id ?? ''),
    };
  }

  private formatTimeLabel(iso: string, timeZone: string): string {
    try {
      return new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone,
      }).format(new Date(iso));
    } catch {
      return iso.slice(11, 16);
    }
  }

  private buildFallbackSlots(date: string, timeZone: string): AvailableSlot[] {
    const hours = ['10:00', '11:00', '14:00', '15:00', '16:00'];
    return hours.map((hhmm) => {
      const startIso = localDateTimeToUtcIso(date, hhmm, timeZone);
      return {
        startIso,
        label: this.formatTimeLabel(startIso, timeZone),
      };
    });
  }
}

