import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  AvailableSlotsResponseDto,
  CreateMeetingDto,
  MeetingResponseDto,
  MeetingsListResponseDto,
  UpdateMeetingDto,
} from './dto/meeting.dto.js';
import { MeetingsService } from './meetings.service.js';

/**
 * REST endpoints for checking Cal.com availability and booking/listing meetings.
 * Routes:
 * - GET   /api/meetings/slots?date=YYYY-MM-DD&timeZone=...
 * - GET   /api/meetings
 * - POST  /api/meetings
 * - PATCH /api/meetings/:id
 */
@ApiTags('Meetings')
@Controller('api/meetings')
export class MeetingsController {
  constructor(private readonly meetingsService: MeetingsService) {}

  @Get('slots')
  @ApiOperation({
    summary: 'Get available booking time slots',
    description:
      'Queries live available time slots for a specific date from Cal.com API v2 (or returns default fallback slots if Cal.com is not configured).',
  })
  @ApiQuery({
    name: 'date',
    required: true,
    description: 'Target date in strict YYYY-MM-DD format.',
    example: '2026-12-22',
  })
  @ApiQuery({
    name: 'timeZone',
    required: false,
    description: 'IANA timezone for slot formatting (defaults to COMPANY_TIMEZONE).',
    example: 'Asia/Dhaka',
  })
  @ApiOkResponse({
    description: 'Available slots for the requested date.',
    type: AvailableSlotsResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid or missing date query parameter.',
    schema: {
      example: {
        statusCode: 400,
        message: 'Invalid date format. Expected YYYY-MM-DD.',
        error: 'Bad Request',
      },
    },
  })
  getSlots(
    @Query('date') date: string,
    @Query('timeZone') timeZone?: string,
  ) {
    return this.meetingsService.getAvailableSlots(date, timeZone);
  }

  @Get()
  @ApiOperation({
    summary: 'List booked meetings',
    description: 'Returns the most recent scheduled meetings stored in PostgreSQL.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum number of meetings to return (1–100, default 50).',
    example: 20,
  })
  @ApiOkResponse({
    description: 'List of booked meetings.',
    type: MeetingsListResponseDto,
  })
  async list(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 50;
    const meetings = await this.meetingsService.listRecent(
      Number.isFinite(parsed) ? parsed : 50,
    );
    return { meetings };
  }

  @Post()
  @ApiOperation({
    summary: 'Book a discovery call / meeting',
    description:
      'Creates a real booking on Cal.com API v2 (generating a Google Meet link and emailing the invite) when configured, persists the record in PostgreSQL `meetings`, and links visitor details to the parent `Conversation`.',
  })
  @ApiBody({ type: CreateMeetingDto })
  @ApiCreatedResponse({
    description: 'Meeting successfully booked and saved.',
    type: MeetingResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Validation failed (missing name, invalid email, invalid slot, or Cal.com slot unavailable).',
    schema: {
      example: {
        statusCode: 400,
        message: 'A valid client email is required.',
        error: 'Bad Request',
      },
    },
  })
  async create(@Body() body: CreateMeetingDto) {
    const { clientPayload } = await this.meetingsService.create(body);
    return { meeting: clientPayload };
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update meeting status or link',
    description:
      'Updates the database status (`PENDING_LINK`, `LINK_SENT`, `COMPLETED`, `CANCELLED`) or attaches a manual video meeting link.',
  })
  @ApiParam({
    name: 'id',
    description: 'PostgreSQL Meeting CUID.',
    example: 'cm9a1meet0001xy1234567890',
  })
  @ApiBody({ type: UpdateMeetingDto })
  @ApiOkResponse({
    description: 'Meeting updated successfully.',
    type: MeetingResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Meeting ID was not found.',
    schema: {
      example: {
        statusCode: 404,
        message: 'Meeting "cm9a1meet0001xy1234567890" not found.',
        error: 'Not Found',
      },
    },
  })
  async update(@Param('id') id: string, @Body() body: UpdateMeetingDto) {
    const meeting = await this.meetingsService.update(id, body);
    return { meeting };
  }
}
