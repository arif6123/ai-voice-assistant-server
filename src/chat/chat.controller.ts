import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  TenantOriginGuard,
  type TenantRequest,
} from '../assistants/guards/tenant-origin.guard.js';
import { ChatService } from './chat.service.js';
import {
  ChatResponseDto,
  EndChatDto,
  EndChatResponseDto,
  SendChatMessageDto,
} from './dto/chat.dto.js';

/**
 * REST endpoints for hybrid text chat.
 * Routes: POST /api/chat, POST /api/chat/end
 */
@ApiTags('Chat')
@Controller('api/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @UseGuards(TenantOriginGuard)
  @ApiOperation({
    summary: 'Send a text chat message',
    description:
      'Sends a visitor message to the AI Receptionist grounded in company knowledge. Automatically creates or resumes a PostgreSQL conversation (upgrading VOICE -> HYBRID if switched from voice), persists both turns, and returns uiAction when booking intent is detected.',
  })
  @ApiBody({ type: SendChatMessageDto })
  @ApiCreatedResponse({
    description: 'AI reply generated and persisted.',
    type: ChatResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Message body was empty.',
    schema: {
      example: {
        statusCode: 400,
        message: 'Message cannot be empty.',
        error: 'Bad Request',
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Server GEMINI_API_KEY is missing or not configured.',
    schema: {
      example: {
        statusCode: 503,
        message:
          'Chat service is not configured: GEMINI_API_KEY is missing on the server.',
        error: 'Service Unavailable',
      },
    },
  })
  @ApiBadGatewayResponse({
    description: 'Upstream Gemini API error (quota exceeded, invalid key, or model error).',
    schema: {
      example: {
        statusCode: 502,
        message: 'AI service quota exceeded. Please try again later.',
        error: 'Bad Gateway',
      },
    },
  })
  sendMessage(@Body() body: SendChatMessageDto, @Req() req: TenantRequest) {
    return this.chatService.sendMessage(body, req.assistant);
  }

  @Post('end')
  @ApiOperation({
    summary: 'End a text chat conversation',
    description:
      'Marks the conversation as ENDED with endedAt timestamp and triggers background visitor insight extraction (called via navigator.sendBeacon on tab close).',
  })
  @ApiBody({ type: EndChatDto })
  @ApiCreatedResponse({
    description: 'Conversation marked as ended.',
    type: EndChatResponseDto,
  })
  endChat(@Body() body: EndChatDto) {
    return this.chatService.endChat(body.conversationId ?? '');
  }
}
