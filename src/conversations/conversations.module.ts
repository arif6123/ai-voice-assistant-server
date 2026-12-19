import { Module } from '@nestjs/common';
import { ConversationInsightsService } from './conversation-insights.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

/**
 * Exports ConversationsService and ConversationInsightsService so both
 * ChatModule and VoiceModule share the same DB & insight extraction layer.
 */
@Module({
  controllers: [ConversationsController],
  providers: [ConversationsService, ConversationInsightsService],
  exports: [ConversationsService, ConversationInsightsService],
})
export class ConversationsModule {}
