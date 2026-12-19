import { Body, Controller, Post } from '@nestjs/common';
import { ChatService, type ChatRequestInput } from './chat.service.js';

/**
 * REST endpoints for hybrid text chat.
 * Routes: POST /api/chat, POST /api/chat/end
 */
@Controller('api/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  // Step 1: Receive a visitor text message and return the AI reply + conversationId
  @Post()
  sendMessage(@Body() body: ChatRequestInput) {
    return this.chatService.sendMessage(body);
  }

  // Step 2: Mark a text conversation as ENDED when the visitor closes the tab
  @Post('end')
  endChat(@Body() body: { conversationId?: string }) {
    return this.chatService.endChat(body.conversationId ?? '');
  }
}
