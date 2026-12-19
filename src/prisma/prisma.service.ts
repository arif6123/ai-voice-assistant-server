import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly pool: Pool;
  private readonly configured: boolean;

  constructor(configService: ConfigService) {
    const connectionString = configService.get<string>('DATABASE_URL')?.trim();
    const pool = new Pool({
      connectionString:
        connectionString || 'postgresql://localhost:5432/postgres',
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    const adapter = new PrismaPg(pool);
    super({
      adapter,
      log:
        process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'],
    });

    this.pool = pool;
    this.configured = Boolean(connectionString);
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async onModuleInit() {
    if (!this.configured) {
      this.logger.warn(
        'DATABASE_URL is not configured; Prisma database queries will fail until it is set.',
      );
      return;
    }

    if (process.env.NODE_ENV === 'test') return;

    try {
      await this.$connect();
      this.logger.log('Connected to PostgreSQL via PrismaPg pool');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to connect to PostgreSQL: ${msg}`);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    await this.pool.end();
  }
}
