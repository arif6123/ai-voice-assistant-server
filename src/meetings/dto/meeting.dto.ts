import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { MeetingStatus } from '../../generated/prisma/client.js';

export class AvailableSlotDto {
  @ApiProperty({
    description: 'Exact ISO-8601 slot start timestamp returned by Cal.com (pass this as startIso when booking).',
    example: '2026-12-22T09:00:00.000+06:00',
  })
  startIso!: string;

  @ApiProperty({
    description: 'Human-readable local time label formatted in the requested timezone.',
    example: '9:00 AM',
  })
  label!: string;
}

export class AvailableSlotsResponseDto {
  @ApiProperty({
    description: 'List of available booking slots for the requested date.',
    type: [AvailableSlotDto],
  })
  slots!: AvailableSlotDto[];

  @ApiProperty({
    description: 'Whether slots were fetched live from Cal.com API v2 or generated as local fallback slots.',
    enum: ['calcom', 'fallback'],
    example: 'calcom',
  })
  source!: 'calcom' | 'fallback';

  @ApiProperty({
    description: 'IANA timezone used to format slot labels.',
    example: 'Asia/Dhaka',
  })
  timeZone!: string;
}

export class CreateMeetingDto {
  @ApiPropertyOptional({
    description: 'Optional Conversation ID to link this meeting to the visitor chat/voice history.',
    example: 'cm9a1b2c30001xy1234567890',
  })
  conversationId?: string;

  @ApiProperty({
    description: 'Full name of the visitor booking the discovery call.',
    example: 'Arifur Rahman',
  })
  clientName!: string;

  @ApiProperty({
    description: 'Valid email address where Cal.com sends the calendar invite and Google Meet link.',
    example: 'arif@example.com',
  })
  clientEmail!: string;

  @ApiPropertyOptional({
    description: 'Optional phone or WhatsApp number.',
    example: '+8801700000000',
  })
  clientPhone?: string;

  @ApiProperty({
    description: 'Selected date in YYYY-MM-DD format.',
    example: '2026-12-22',
  })
  preferredDate!: string;

  @ApiProperty({
    description: 'Selected time label (e.g. "9:00 AM" or "15:00").',
    example: '9:00 AM',
  })
  preferredTime!: string;

  @ApiPropertyOptional({
    description: 'Exact ISO-8601 slot timestamp from GET /api/meetings/slots for precise Cal.com booking.',
    example: '2026-12-22T09:00:00.000+06:00',
  })
  startIso?: string;

  @ApiPropertyOptional({
    description: 'Attendee IANA timezone (defaults to COMPANY_TIMEZONE, e.g. Asia/Dhaka).',
    example: 'Asia/Dhaka',
  })
  timezone?: string;

  @ApiProperty({
    description: 'Short project topic or purpose of the call.',
    example: 'Shopify E-commerce Website',
  })
  topic!: string;

  @ApiPropertyOptional({
    description: 'Optional additional project notes.',
    example: 'Need multi-vendor checkout and Stripe integration.',
  })
  notes?: string;
}

export class UpdateMeetingDto {
  @ApiPropertyOptional({
    description: 'Updated database status of the meeting.',
    enum: ['PENDING_LINK', 'LINK_SENT', 'COMPLETED', 'CANCELLED'],
    example: 'LINK_SENT',
  })
  status?: MeetingStatus;

  @ApiPropertyOptional({
    description: 'Manual Google Meet / Zoom link to attach to the meeting.',
    example: 'https://meet.google.com/abc-defg-hij',
  })
  meetingLink?: string;
}

export class MeetingItemDto {
  @ApiProperty({
    description: 'Unique PostgreSQL meeting ID.',
    example: 'cm9a1meet0001xy1234567890',
  })
  id!: string;

  @ApiProperty({
    description: 'Meeting topic / title.',
    example: 'Shopify E-commerce Website',
  })
  title!: string;

  @ApiProperty({
    description: 'Scheduled date (YYYY-MM-DD).',
    example: '2026-12-22',
  })
  date!: string;

  @ApiProperty({
    description: 'Scheduled local time label.',
    example: '9:00 AM',
  })
  time!: string;

  @ApiPropertyOptional({
    description: 'IANA timezone of the meeting.',
    example: 'Asia/Dhaka',
  })
  timezone?: string;

  @ApiPropertyOptional({
    description: 'Attendee email address.',
    example: 'arif@example.com',
  })
  attendeeEmail?: string;

  @ApiPropertyOptional({
    description: 'Auto-generated Google Meet / video link from Cal.com (if configured).',
    example: 'https://meet.google.com/abc-defg-hij',
  })
  meetingLink?: string;

  @ApiProperty({
    description: 'Frontend display status of the booking.',
    enum: ['Confirmed', 'Pending Link'],
    example: 'Confirmed',
  })
  status!: 'Confirmed' | 'Pending Link';
}

export class MeetingResponseDto {
  @ApiProperty({
    description: 'Booked or updated meeting record.',
    type: MeetingItemDto,
  })
  meeting!: MeetingItemDto;
}

export class MeetingsListResponseDto {
  @ApiProperty({
    description: 'Most recent booked meetings ordered newest first.',
    type: [MeetingItemDto],
  })
  meetings!: MeetingItemDto[];
}
