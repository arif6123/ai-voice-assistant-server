import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { EmailDeliveryMode, VoiceName } from '../../generated/prisma/enums.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const DURATIONS = [15, 30, 45, 60] as const;

export class ServiceItemDto {
  @IsString()
  @MaxLength(64)
  id!: string;

  @IsString()
  @MaxLength(120)
  name!: string;

  @IsString()
  @MaxLength(60)
  timeline!: string;

  @IsString()
  @MaxLength(600)
  description!: string;
}

export class FaqItemDto {
  @IsString()
  @MaxLength(64)
  id!: string;

  @IsString()
  @MaxLength(240)
  question!: string;

  @IsString()
  @MaxLength(1000)
  answer!: string;
}

export class UpdateAssistantDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brandName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase letters, numbers, and hyphens.',
  })
  @MaxLength(50)
  slug?: string;

  @ApiPropertyOptional({ enum: VoiceName })
  @IsOptional()
  @IsEnum(VoiceName)
  voiceName?: VoiceName;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  websiteUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  companySummary?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  workingHours?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  contactEmail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  contactPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  timezone?: string;

  @ApiPropertyOptional({ type: [ServiceItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ServiceItemDto)
  services?: ServiceItemDto[];

  @ApiPropertyOptional({ type: [FaqItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => FaqItemDto)
  faqs?: FaqItemDto[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  aiRules?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  extraNotes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  bookingEnabled?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsIn(WEEKDAYS, { each: true })
  bookingDays?: string[];

  @ApiPropertyOptional({ example: '10:00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'Start time must use HH:mm format.' })
  bookingStartTime?: string;

  @ApiPropertyOptional({ example: '18:00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'End time must use HH:mm format.' })
  bookingEndTime?: string;

  @ApiPropertyOptional({ enum: DURATIONS })
  @IsOptional()
  @IsInt()
  @IsIn(DURATIONS)
  bookingDurationMinutes?: 15 | 30 | 45 | 60;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  staticMeetingUrl?: string;

  @ApiPropertyOptional({ enum: EmailDeliveryMode })
  @IsOptional()
  @IsEnum(EmailDeliveryMode)
  emailMode?: EmailDeliveryMode;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  notificationEmail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  smtpHost?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  smtpPort?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  smtpUser?: string;

  @ApiPropertyOptional({
    description: 'Plaintext app password — encrypted at rest via AES-256-GCM. Omit or leave blank to keep existing.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  smtpPassword?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  allowedDomains?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class TestEmailDto {
  @ApiPropertyOptional({ example: 'owner@company.com' })
  @IsOptional()
  @IsEmail()
  toEmail?: string;
}
