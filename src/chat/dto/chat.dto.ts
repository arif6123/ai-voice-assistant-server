import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { MeetingItemDto } from '../../meetings/dto/meeting.dto.js';

export class SendChatMessageDto {
  @ApiPropertyOptional({
    description: 'Optional tenant slug or publicKey.',
    example: 'velotexa',
  })
  @IsOptional()
  @IsString()
  assistantKey?: string;

  @ApiPropertyOptional({
    description:
      'Existing PostgreSQL Conversation ID to continue a chat or hybrid voice+chat thread. Omit on the first message to start a new conversation.',
    example: 'cm9a1b2c30001xy1234567890',
  })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiProperty({
    description:
      'Visitor message text (max 2,000 characters). Supports English, Bangla, or any other language.',
    example: 'What web development services do you offer?',
    maxLength: 2000,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message!: string;
}

export class EndChatDto {
  @ApiProperty({
    description: 'Conversation ID to mark as ENDED (typically sent on tab close via sendBeacon).',
    example: 'cm9a1b2c30001xy1234567890',
  })
  @IsOptional()
  @IsString()
  conversationId!: string;
}

export class ChatUiActionPrefillDto {
  @ApiPropertyOptional({
    description: 'Detected project topic to pre-fill in the booking form.',
    example: 'E-commerce Website',
  })
  topic?: string;

  @ApiPropertyOptional({
    description: 'Known visitor name if previously mentioned in the conversation.',
    example: 'Arifur Rahman',
  })
  name?: string;

  @ApiPropertyOptional({
    description: 'Known visitor email if previously mentioned in the conversation.',
    example: 'arif@example.com',
  })
  email?: string;
}

export class ChatUiActionDto {
  @ApiProperty({
    description: 'Frontend UI action to trigger alongside the assistant reply.',
    enum: ['SHOW_BOOKING_FORM'],
    example: 'SHOW_BOOKING_FORM',
  })
  type!: 'SHOW_BOOKING_FORM';

  @ApiPropertyOptional({
    description: 'Optional values to pre-fill in the inline booking card.',
    type: ChatUiActionPrefillDto,
  })
  prefill?: ChatUiActionPrefillDto;
}

export class ChatResponseDto {
  @ApiProperty({
    description: 'Conversation ID stored in PostgreSQL (null only if DATABASE_URL is not configured).',
    example: 'cm9a1b2c30001xy1234567890',
    nullable: true,
  })
  conversationId!: string | null;

  @ApiProperty({
    description: 'Active conversation channel (auto-upgrades to HYBRID when both Voice and Chat are used).',
    enum: ['CHAT', 'VOICE', 'HYBRID'],
    example: 'CHAT',
  })
  channel!: string;

  @ApiProperty({
    description: 'AI Receptionist reply grounded in the configured company knowledge base.',
    example:
      'We offer custom web development, mobile apps, e-commerce stores, SEO, and AI automation. Would you like to book a free discovery call?',
  })
  reply!: string;

  @ApiPropertyOptional({
    description: 'Present if the assistant booked a meeting during this turn.',
    type: MeetingItemDto,
  })
  bookedMeeting?: MeetingItemDto;

  @ApiPropertyOptional({
    description: 'Present when the visitor expresses booking intent, instructing the frontend to open the inline booking card.',
    type: ChatUiActionDto,
  })
  uiAction?: ChatUiActionDto;
}

export class EndChatResponseDto {
  @ApiProperty({
    description: 'Whether the conversation was marked ENDED successfully.',
    example: true,
  })
  ok!: boolean;
}
