import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { AppService } from './app.service.js';

class HealthResponseDto {
  @ApiProperty({ example: 'ok' })
  status!: string;

  @ApiProperty({ example: 'ai-voice-assistant-server' })
  service!: string;

  @ApiProperty({ example: 142 })
  uptimeSeconds!: number;

  @ApiProperty({ example: '2026-12-21T02:15:00.000Z' })
  timestamp!: string;
}

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: 'Root status message',
    description: 'Returns a basic text greeting confirming the HTTP server is reachable.',
  })
  @ApiOkResponse({
    description: 'Server is reachable.',
    schema: { type: 'string', example: 'Hello World!' },
  })
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  @ApiOperation({
    summary: 'Service health check',
    description: 'Returns server uptime and timestamp for Docker/Caddy health checks.',
  })
  @ApiOkResponse({
    description: 'Service is healthy.',
    type: HealthResponseDto,
  })
  getHealth(): HealthResponseDto {
    return {
      status: 'ok',
      service: 'ai-voice-assistant-server',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
