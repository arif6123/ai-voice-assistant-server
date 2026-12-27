import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { UserRole, VoiceName } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';

export interface AuthResponse {
  accessToken: string;
  user: {
    id: string;
    email: string;
    role: UserRole;
  };
  assistant: {
    id: string;
    brandName: string;
    slug: string;
    publicKey: string;
  } | null;
}

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'dashboard',
  'login',
  'register',
  'widget',
  'health',
  'docs',
]);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();
    const companyName = dto.companyName.trim();

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const slug = await this.generateUniqueSlug(companyName);
    const publicKey = `pk_live_${randomBytes(12).toString('hex')}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          role: UserRole.CUSTOMER,
          isActive: true,
        },
        select: { id: true, email: true, role: true },
      });

      const assistant = await tx.assistant.create({
        data: {
          userId: user.id,
          brandName: companyName,
          slug,
          publicKey,
          voiceName: VoiceName.Aoede,
          contactEmail: email,
          notificationEmail: email,
          compiledPrompt: `You are the AI Voice & Chat Receptionist for ${companyName}. Be warm, concise, and helpful.`,
        },
        select: { id: true, brandName: true, slug: true, publicKey: true },
      });

      return { user, assistant };
    });

    const accessToken = await this.signToken(
      result.user.id,
      result.user.email,
      result.user.role,
    );

    this.logger.log(
      `Registered user ${result.user.id} with starter assistant ${result.assistant.slug}`,
    );

    return {
      accessToken,
      user: result.user,
      assistant: result.assistant,
    };
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        assistants: {
          take: 1,
          orderBy: { createdAt: 'asc' },
          select: { id: true, brandName: true, slug: true, publicKey: true },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (!user.isActive) {
      throw new ForbiddenException(
        'This account is suspended. Please contact support.',
      );
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const accessToken = await this.signToken(user.id, user.email, user.role);

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      assistant: user.assistants[0] ?? null,
    };
  }

  async me(userId: string): Promise<{
    user: { id: string; email: string; role: UserRole; isActive: boolean };
    assistant: {
      id: string;
      brandName: string;
      slug: string;
      publicKey: string;
    } | null;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        assistants: {
          take: 1,
          orderBy: { createdAt: 'asc' },
          select: { id: true, brandName: true, slug: true, publicKey: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User account not found.');
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
      assistant: user.assistants[0] ?? null,
    };
  }

  private async signToken(
    userId: string,
    email: string,
    role: UserRole,
  ): Promise<string> {
    return this.jwtService.signAsync({
      sub: userId,
      email,
      role,
    });
  }

  private async generateUniqueSlug(companyName: string): Promise<string> {
    const base =
      companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'company';

    const candidate = RESERVED_SLUGS.has(base) ? `${base}-ai` : base;

    const exists = await this.prisma.assistant.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;

    return `${candidate}-${randomBytes(2).toString('hex')}`;
  }
}
