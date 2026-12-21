import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ConversationsService } from './conversations.service.js';
import {
  ConversationDetailResponseDto,
  ConversationsListResponseDto,
} from './dto/conversation.dto.js';

/**
 * Read-only REST endpoints to inspect saved conversations, transcripts, and visitor interests.
 * Routes: GET /api/conversations, GET /api/conversations/:id
 */
@ApiTags('Conversations')
@Controller('api/conversations')
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Get()
  @ApiOperation({
    summary: 'List recent conversations',
    description:
      'Returns the most recent VOICE, CHAT, and HYBRID conversations stored in PostgreSQL, including AI-extracted interestedTopic, summary, visitor contact info, and message/meeting counts.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum number of conversations to return (clamped between 1 and 100, default 50).',
    example: 20,
  })
  @ApiOkResponse({
    description: 'List of recent conversations.',
    type: ConversationsListResponseDto,
  })
  async list(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 50;
    const conversations = await this.conversationsService.listRecent(
      Number.isFinite(parsed) ? parsed : 50,
    );
    return { conversations };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get full conversation detail',
    description:
      'Returns one conversation by ID including its full chronological message transcript and any linked booked meetings.',
  })
  @ApiParam({
    name: 'id',
    description: 'PostgreSQL Conversation CUID.',
    example: 'cm9a1b2c30001xy1234567890',
  })
  @ApiOkResponse({
    description: 'Full conversation with messages and meetings.',
    type: ConversationDetailResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation ID was not found.',
    schema: {
      example: {
        statusCode: 404,
        message: 'Conversation "cm9a1b2c30001xy1234567890" not found.',
        error: 'Not Found',
      },
    },
  })
  async getOne(@Param('id') id: string) {
    const conversation = await this.conversationsService.findById(id);
    if (!conversation) {
      throw new NotFoundException(`Conversation "${id}" not found.`);
    }
    return { conversation };
  }
}
