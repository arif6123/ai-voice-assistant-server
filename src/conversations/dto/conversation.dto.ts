import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ConversationCountDto {
  @ApiProperty({ description: 'Total messages in this conversation.', example: 6 })
  messages!: number;

  @ApiProperty({ description: 'Total meetings booked from this conversation.', example: 1 })
  meetings!: number;
}

export class ConversationMessageDto {
  @ApiProperty({ example: 'cm9a1msg0001xy1234567890' })
  id!: string;

  @ApiProperty({ example: 'cm9a1b2c30001xy1234567890' })
  conversationId!: string;

  @ApiProperty({ enum: ['USER', 'ASSISTANT'], example: 'USER' })
  role!: 'USER' | 'ASSISTANT';

  @ApiProperty({ example: 'What web development services do you offer?' })
  content!: string;

  @ApiProperty({ example: '2026-12-20T14:30:00.000Z' })
  createdAt!: string;
}

export class ConversationSummaryDto {
  @ApiProperty({ example: 'cm9a1b2c30001xy1234567890' })
  id!: string;

  @ApiProperty({ enum: ['VOICE', 'CHAT', 'HYBRID'], example: 'HYBRID' })
  channel!: 'VOICE' | 'CHAT' | 'HYBRID';

  @ApiProperty({ enum: ['ACTIVE', 'ENDED'], example: 'ENDED' })
  status!: 'ACTIVE' | 'ENDED';

  @ApiPropertyOptional({ example: 'Arifur Rahman', nullable: true })
  visitorName?: string | null;

  @ApiPropertyOptional({ example: 'arif@example.com', nullable: true })
  visitorEmail?: string | null;

  @ApiPropertyOptional({ example: '+8801700000000', nullable: true })
  visitorPhone?: string | null;

  @ApiPropertyOptional({
    description: 'AI-classified topic of interest extracted in the background.',
    example: 'E-commerce',
    nullable: true,
  })
  interestedTopic?: string | null;

  @ApiPropertyOptional({
    description: 'Concise 1-2 sentence AI summary of what the visitor asked about.',
    example: 'Visitor asked about Shopify e-commerce pricing and booked a discovery call.',
    nullable: true,
  })
  summary?: string | null;

  @ApiProperty({ example: '2026-12-20T14:30:00.000Z' })
  createdAt!: string;

  @ApiPropertyOptional({ example: '2026-12-20T14:35:12.000Z', nullable: true })
  endedAt?: string | null;

  @ApiProperty({ example: '2026-12-20T14:35:12.000Z' })
  updatedAt!: string;

  @ApiProperty({ type: ConversationCountDto })
  _count!: ConversationCountDto;
}

export class ConversationDetailDto {
  @ApiProperty({ example: 'cm9a1b2c30001xy1234567890' })
  id!: string;

  @ApiProperty({ enum: ['VOICE', 'CHAT', 'HYBRID'], example: 'HYBRID' })
  channel!: 'VOICE' | 'CHAT' | 'HYBRID';

  @ApiProperty({ enum: ['ACTIVE', 'ENDED'], example: 'ENDED' })
  status!: 'ACTIVE' | 'ENDED';

  @ApiPropertyOptional({ example: 'Arifur Rahman', nullable: true })
  visitorName?: string | null;

  @ApiPropertyOptional({ example: 'arif@example.com', nullable: true })
  visitorEmail?: string | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  visitorPhone?: string | null;

  @ApiPropertyOptional({ example: 'E-commerce', nullable: true })
  interestedTopic?: string | null;

  @ApiPropertyOptional({
    example: 'Visitor asked about Shopify e-commerce pricing and timelines.',
    nullable: true,
  })
  summary?: string | null;

  @ApiProperty({ example: '2026-12-20T14:30:00.000Z' })
  createdAt!: string;

  @ApiPropertyOptional({ example: '2026-12-20T14:35:12.000Z', nullable: true })
  endedAt?: string | null;

  @ApiProperty({ example: '2026-12-20T14:35:12.000Z' })
  updatedAt!: string;

  @ApiProperty({ type: [ConversationMessageDto] })
  messages!: ConversationMessageDto[];

  @ApiProperty({
    description: 'Meetings booked during this conversation.',
    type: 'array',
    items: { type: 'object' },
  })
  meetings!: Record<string, unknown>[];
}

export class ConversationsListResponseDto {
  @ApiProperty({ type: [ConversationSummaryDto] })
  conversations!: ConversationSummaryDto[];
}

export class ConversationDetailResponseDto {
  @ApiProperty({ type: ConversationDetailDto })
  conversation!: ConversationDetailDto;
}
