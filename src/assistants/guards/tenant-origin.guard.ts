import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Assistant } from '../../generated/prisma/client.js';
import { AssistantsService } from '../assistants.service.js';

export interface TenantRequest extends Request {
  assistant?: Assistant;
}

@Injectable()
export class TenantOriginGuard implements CanActivate {
  constructor(private readonly assistantsService: AssistantsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const identifier =
      (request.headers['x-assistant-key'] as string | undefined) ??
      (request.query?.assistantKey as string | undefined) ??
      (request.query?.key as string | undefined) ??
      (request.query?.slug as string | undefined) ??
      (request.body as { assistantKey?: string } | undefined)?.assistantKey;

    const assistant =
      await this.assistantsService.resolveByIdentifier(identifier);

    if (!assistant) {
      throw new NotFoundException('Assistant not found.');
    }

    if (!assistant.isActive) {
      throw new ForbiddenException(
        'This AI receptionist is currently paused.',
      );
    }

    const origin = request.headers.origin;
    if (!this.assistantsService.isOriginAllowed(assistant, origin)) {
      throw new ForbiddenException(
        'This domain is not authorized to use this assistant.',
      );
    }

    request.assistant = assistant;
    return true;
  }
}
