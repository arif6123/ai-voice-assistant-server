import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AssistantsService } from '../assistants/assistants.service.js';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ConversationsService } from './conversations.service.js';
import {
  ConversationDetailResponseDto,
  ConversationsListResponseDto,
} from './dto/conversation.dto.js';

@ApiTags('Conversations')
@Controller('api/conversations')
export class ConversationsController {
  constructor(
    private readonly conversationsService: ConversationsService,
    private readonly assistantsService: AssistantsService,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'List recent conversations scoped to the logged-in company',
  })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiOkResponse({ type: ConversationsListResponseDto })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    const assistantId = await this.assistantsService.getAssistantIdForUser(
      user.userId,
    );
    const parsed = limit ? Number(limit) : 50;
    const conversations = await this.conversationsService.listRecent(
      Number.isFinite(parsed) ? parsed : 50,
      assistantId,
    );
    return { conversations };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get full conversation detail for the logged-in company' })
  @ApiParam({ name: 'id', description: 'PostgreSQL Conversation CUID.' })
  @ApiOkResponse({ type: ConversationDetailResponseDto })
  @ApiNotFoundResponse({ description: 'Conversation ID was not found.' })
  async getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const assistantId = await this.assistantsService.getAssistantIdForUser(
      user.userId,
    );
    const conversation = await this.conversationsService.findById(id);
    if (!conversation || conversation.assistantId !== assistantId) {
      throw new NotFoundException(`Conversation "${id}" not found.`);
    }
    return { conversation };
  }
}
