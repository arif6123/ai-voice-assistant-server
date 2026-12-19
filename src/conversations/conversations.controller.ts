import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { ConversationsService } from './conversations.service.js';

/**
 * Read-only REST endpoints to inspect saved conversations, transcripts, and visitor interests.
 * Routes: GET /api/conversations, GET /api/conversations/:id
 */
@Controller('api/conversations')
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  // Step 1: Return recent conversations (supports optional ?limit=20 query param)
  @Get()
  async list(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 50;
    const conversations = await this.conversationsService.listRecent(
      Number.isFinite(parsed) ? parsed : 50,
    );
    return { conversations };
  }

  // Step 2: Return one full conversation with all its messages, or 404 if ID doesn't exist
  @Get(':id')
  async getOne(@Param('id') id: string) {
    const conversation = await this.conversationsService.findById(id);
    if (!conversation) {
      throw new NotFoundException(`Conversation "${id}" not found.`);
    }
    return { conversation };
  }
}
