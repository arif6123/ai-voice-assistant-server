import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { MeetingStatus } from '../../generated/prisma/enums.js';

export class AvailableSlotDto {
  @ApiProperty({
    description: 'ISO-8601 slot start timestamp.',
    example: '2026-12-28T10:00:00.000Z',
  })
  startIso!: string;

  @ApiProperty({
    description: 'Human-readable local time label.',
    example: '10:00 AM',
  })
  label!: string;
}

export class AvailableSlotsResponseDto {
  @ApiProperty({
    description: 'Available booking slots for the requested date.',
    type: [AvailableSlotDto],
  })
  slots!: AvailableSlotDto[];

  @ApiProperty({
    description: 'Slot engine source.',
    enum: ['builtin', 'paused'],
    example: 'builtin',
  })
  source!: 'builtin' | 'paused';

  @ApiProperty({
    description: 'IANA timezone used for the schedule.',
    example: 'Asia/Dhaka',
  })
  timeZone!: string;
}

export class CreateMeetingDto {
  @ApiPropertyOptional({
    description: 'Optional tenant slug or publicKey.',
    example: 'velotexa',
  })
  @IsOptional()
  @IsString()
  assistantKey?: string;

  @ApiPropertyOptional({
    description: 'Optional Conversation ID to link this meeting to visitor history.',
  })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiProperty({ example: 'Arifur Rahman' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  clientName!: string;

  @ApiProperty({ example: 'arif@example.com' })
  @IsEmail()
  clientEmail!: string;

  @ApiPropertyOptional({ example: '+8801700000000' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  clientPhone?: string;

  @ApiProperty({ example: '2026-12-28' })
  @IsString()
  @IsNotEmpty()
  preferredDate!: string;

  @ApiProperty({ example: '10:00 AM' })
  @IsString()
  @IsNotEmpty()
  preferredTime!: string;

  @ApiPropertyOptional({ example: '2026-12-28T10:00:00.000Z' })
  @IsOptional()
  @IsString()
  startIso?: string;

  @ApiPropertyOptional({ example: 'Asia/Dhaka' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiProperty({ example: 'Shopify E-commerce Website' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  topic!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateMeetingDto {
  @ApiPropertyOptional({ enum: MeetingStatus })
  @IsOptional()
  @IsEnum(MeetingStatus)
  status?: MeetingStatus;

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  meetingLink?: string;
}

export class MeetingItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  date!: string;

  @ApiProperty()
  time!: string;

  @ApiPropertyOptional()
  timezone?: string;

  @ApiPropertyOptional()
  attendeeEmail?: string;

  @ApiPropertyOptional()
  meetingLink?: string;

  @ApiProperty({ enum: ['Confirmed', 'Pending Link'] })
  status!: 'Confirmed' | 'Pending Link';
}

export class MeetingResponseDto {
  @ApiProperty({ type: MeetingItemDto })
  meeting!: MeetingItemDto;
}

export class MeetingsListResponseDto {
  @ApiProperty({ type: [MeetingItemDto] })
  meetings!: MeetingItemDto[];
}
