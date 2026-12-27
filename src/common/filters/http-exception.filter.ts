import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

interface ErrorPayload {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
}

interface PrismaKnownErrorLike {
  code?: unknown;
  meta?: { target?: unknown };
}

function isPrismaKnownError(
  err: unknown,
): err is { code: string; meta?: { target?: unknown } } {
  if (typeof err !== 'object' || err === null) return false;
  const candidate = err as PrismaKnownErrorLike;
  return typeof candidate.code === 'string' && /^P\d{4}$/.test(candidate.code);
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const path = request?.url ?? '';
    const timestamp = new Date().toISOString();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const body =
        typeof raw === 'string'
          ? { error: HttpStatus[status] ?? 'Error', message: raw }
          : (raw as { error?: string; message?: string | string[] });

      const payload: ErrorPayload = {
        statusCode: status,
        error: body.error ?? HttpStatus[status] ?? 'Error',
        message: body.message ?? exception.message,
        path,
        timestamp,
      };
      response.status(status).json(payload);
      return;
    }

    if (isPrismaKnownError(exception)) {
      if (exception.code === 'P2002') {
        const target = Array.isArray(exception.meta?.target)
          ? exception.meta.target.join(', ')
          : 'value';
        const payload: ErrorPayload = {
          statusCode: HttpStatus.CONFLICT,
          error: 'Conflict',
          message: `A record with this ${target} already exists.`,
          path,
          timestamp,
        };
        response.status(HttpStatus.CONFLICT).json(payload);
        return;
      }

      if (exception.code === 'P2025') {
        const payload: ErrorPayload = {
          statusCode: HttpStatus.NOT_FOUND,
          error: 'Not Found',
          message: 'The requested resource was not found.',
          path,
          timestamp,
        };
        response.status(HttpStatus.NOT_FOUND).json(payload);
        return;
      }

      if (exception.code === 'P2003') {
        const payload: ErrorPayload = {
          statusCode: HttpStatus.BAD_REQUEST,
          error: 'Bad Request',
          message: 'Referenced record does not exist.',
          path,
          timestamp,
        };
        response.status(HttpStatus.BAD_REQUEST).json(payload);
        return;
      }
    }

    const msg =
      exception instanceof Error ? exception.message : 'Unknown error';
    this.logger.error(`Unhandled exception on ${path}: ${msg}`);

    const payload: ErrorPayload = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Something went wrong. Please try again later.',
      path,
      timestamp,
    };
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(payload);
  }
}
