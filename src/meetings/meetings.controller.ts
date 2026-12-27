import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AssistantsService } from '../assistants/assistants.service.js';
import {
  TenantOriginGuard,
  type TenantRequest,
} from '../assistants/guards/tenant-origin.guard.js';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  AvailableSlotsResponseDto,
  CreateMeetingDto,
  MeetingResponseDto,
  MeetingsListResponseDto,
  UpdateMeetingDto,
} from './dto/meeting.dto.js';
import { MeetingsService } from './meetings.service.js';

@ApiTags('Meetings')
@Controller('api/meetings')
export class MeetingsController {
  constructor(
    private readonly meetingsService: MeetingsService,
    private readonly assistantsService: AssistantsService,
  ) {}

  @Get('slots')
  @UseGuards(TenantOriginGuard)
  @ApiOperation({
    summary: 'Get white-label available booking slots for a date',
  })
  @ApiQuery({ name: 'date', required: true, example: '2026-12-28' })
  @ApiQuery({ name: 'timeZone', required: false, example: 'Asia/Dhaka' })
  @ApiQuery({ name: 'assistantKey', required: false, example: 'velotexa' })
  @ApiOkResponse({ type: AvailableSlotsResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid or missing date parameter.' })
  getSlots(
    @Query('date') date: string,
    @Query('timeZone') timeZone: string | undefined,
    @Req() req: TenantRequest,
  ) {
    return this.meetingsService.getAvailableSlots(date, timeZone, req.assistant);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List recent booked meetings for the logged-in company' })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiOkResponse({ type: MeetingsListResponseDto })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    const assistantId = await this.assistantsService.getAssistantIdForUser(
      user.userId,
    );
    const parsed = limit ? Number(limit) : 50;
    const meetings = await this.meetingsService.listRecent(
      Number.isFinite(parsed) ? parsed : 50,
      assistantId,
    );
    return { meetings };
  }

  @Post()
  @UseGuards(TenantOriginGuard)
  @ApiOperation({
    summary: 'Book a white-label meeting slot and send company-branded .ics email',
  })
  @ApiBody({ type: CreateMeetingDto })
  @ApiCreatedResponse({ type: MeetingResponseDto })
  async create(@Body() body: CreateMeetingDto, @Req() req: TenantRequest) {
    const { clientPayload } = await this.meetingsService.create(
      body,
      req.assistant,
    );
    return { meeting: clientPayload };
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update meeting status or link' })
  @ApiParam({ name: 'id', description: 'PostgreSQL Meeting CUID.' })
  @ApiBody({ type: UpdateMeetingDto })
  @ApiOkResponse({ type: MeetingResponseDto })
  @ApiNotFoundResponse({ description: 'Meeting ID was not found.' })
  async update(@Param('id') id: string, @Body() body: UpdateMeetingDto) {
    const meeting = await this.meetingsService.update(id, body);
    return { meeting };
  }
}
