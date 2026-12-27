import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  AssistantsService,
  type PublicAssistantInfo,
  type SafeAssistantResponse,
} from './assistants.service.js';
import {
  TestEmailDto,
  UpdateAssistantDto,
} from './dto/update-assistant.dto.js';

@ApiTags('Assistants')
@Controller('api')
export class AssistantsController {
  constructor(private readonly assistantsService: AssistantsService) {}

  @Get('assistant')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the logged-in company Assistant Setup config' })
  getMyAssistant(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SafeAssistantResponse> {
    return this.assistantsService.getForUser(user.userId);
  }

  @Get('assistant/stats')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get real PostgreSQL usage metrics and visitor interest breakdown',
  })
  getMyStats(@CurrentUser() user: AuthenticatedUser) {
    return this.assistantsService.getStatsForUser(user.userId);
  }

  @Patch('assistant')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Update Assistant Setup, encrypt SMTP password, recompile prompt, and invalidate cache',
  })
  updateMyAssistant(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateAssistantDto,
  ): Promise<SafeAssistantResponse> {
    return this.assistantsService.updateForUser(user.userId, dto);
  }

  @Post('assistant/test-email')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Send a white-label test booking confirmation email with invite.ics',
  })
  sendTestEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TestEmailDto,
  ) {
    return this.assistantsService.sendTestEmail(user.userId, dto);
  }

  @Get('public/assistant/:identifier')
  @ApiOperation({
    summary: 'Get safe public assistant metadata by slug or publicKey',
  })
  getPublicAssistant(
    @Param('identifier') identifier: string,
    @Headers('origin') origin?: string,
  ): Promise<PublicAssistantInfo> {
    return this.assistantsService.getPublicByIdentifier(identifier, origin);
  }
}
