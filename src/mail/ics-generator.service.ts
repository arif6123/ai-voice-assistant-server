import { Injectable } from '@nestjs/common';

export interface IcsEventInput {
  uid: string;
  title: string;
  description: string;
  startDate: Date;
  durationMinutes: number;
  organizerName: string;
  organizerEmail: string;
  attendeeName: string;
  attendeeEmail: string;
  meetingUrl?: string | null;
}

function formatUtcIcsDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    'T',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    'Z',
  ].join('');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

@Injectable()
export class IcsGeneratorService {
  generate(input: IcsEventInput): string {
    const endDate = new Date(
      input.startDate.getTime() + input.durationMinutes * 60_000,
    );
    const dtStamp = formatUtcIcsDate(new Date());
    const dtStart = formatUtcIcsDate(input.startDate);
    const dtEnd = formatUtcIcsDate(endDate);

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Velotexa Voice//White-Label Booking//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:${input.uid}@velotexa.com`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${escapeIcsText(input.title)}`,
      `DESCRIPTION:${escapeIcsText(input.description)}`,
      `ORGANIZER;CN="${escapeIcsText(input.organizerName)}":mailto:${input.organizerEmail}`,
      `ATTENDEE;CN="${escapeIcsText(input.attendeeName)}";RSVP=TRUE:mailto:${input.attendeeEmail}`,
    ];

    if (input.meetingUrl?.trim()) {
      lines.push(`LOCATION:${escapeIcsText(input.meetingUrl.trim())}`);
      lines.push(`URL:${input.meetingUrl.trim()}`);
    }

    lines.push('STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR');
    return `${lines.join('\r\n')}\r\n`;
  }
}
