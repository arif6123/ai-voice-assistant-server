import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CryptoService } from '../common/crypto.service.js';
import type { Assistant, Prisma } from '../generated/prisma/client.js';
import { EmailDeliveryMode } from '../generated/prisma/enums.js';
import {
  EmailDeliveryService,
  type EmailDeliveryResult,
} from '../mail/email-delivery.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  TestEmailDto,
  UpdateAssistantDto,
} from './dto/update-assistant.dto.js';
import {
  PromptCompilerService,
  type CompanyFaqItem,
  type CompanyServiceItem,
} from './prompt-compiler.service.js';
import { TenantCacheService } from './tenant-cache.service.js';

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

export interface SafeAssistantResponse {
  id: string;
  brandName: string;
  slug: string;
  publicKey: string;
  voiceName: Assistant['voiceName'];
  websiteUrl: string;
  companySummary: string;
  location: string;
  workingHours: string;
  contactEmail: string;
  contactPhone: string;
  timezone: string;
  services: CompanyServiceItem[];
  faqs: CompanyFaqItem[];
  aiRules: string[];
  extraNotes: string;
  compiledPromptLength: number;
  bookingEnabled: boolean;
  bookingDays: string[];
  bookingStartTime: string;
  bookingEndTime: string;
  bookingDurationMinutes: number;
  staticMeetingUrl: string;
  emailMode: 'platform' | 'custom_smtp';
  notificationEmail: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  hasSmtpPassword: boolean;
  allowedDomains: string[];
  isActive: boolean;
}

export interface PublicAssistantInfo {
  id: string;
  brandName: string;
  slug: string;
  voiceName: Assistant['voiceName'];
  bookingEnabled: boolean;
  bookingDurationMinutes: number;
  timezone: string;
  isActive: boolean;
  allowedDomains: string[];
}

@Injectable()
export class AssistantsService {
  private readonly logger = new Logger(AssistantsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly promptCompiler: PromptCompilerService,
    private readonly tenantCache: TenantCacheService,
    private readonly emailDelivery: EmailDeliveryService,
  ) {}

  async getForUser(userId: string): Promise<SafeAssistantResponse> {
    const assistant = await this.prisma.assistant.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    if (!assistant) {
      throw new NotFoundException('Assistant configuration not found.');
    }

    return this.toSafeResponse(assistant);
  }

  async getAssistantIdForUser(userId: string): Promise<string> {
    const assistant = await this.prisma.assistant.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!assistant) {
      throw new NotFoundException('Assistant configuration not found.');
    }
    return assistant.id;
  }

  async getStatsForUser(userId: string): Promise<{
    totalConversations: number;
    voiceConversations: number;
    chatConversations: number;
    hybridConversations: number;
    totalMessages: number;
    totalMeetings: number;
    topInterests: { topic: string; count: number; pct: number }[];
  }> {
    const assistantId = await this.getAssistantIdForUser(userId);

    const [conversations, totalMessages, totalMeetings] = await Promise.all([
      this.prisma.conversation.findMany({
        where: { assistantId },
        select: { channel: true, interestedTopic: true },
      }),
      this.prisma.message.count({
        where: { conversation: { assistantId } },
      }),
      this.prisma.meeting.count({
        where: { assistantId },
      }),
    ]);

    let voiceConversations = 0;
    let chatConversations = 0;
    let hybridConversations = 0;
    const topicCounts = new Map<string, number>();

    for (const c of conversations) {
      if (c.channel === 'VOICE') voiceConversations += 1;
      else if (c.channel === 'CHAT') chatConversations += 1;
      else hybridConversations += 1;

      const topic = c.interestedTopic?.trim() || 'General Inquiry';
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }

    const totalConversations = conversations.length;
    const topInterests = Array.from(topicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([topic, count]) => ({
        topic,
        count,
        pct:
          totalConversations > 0
            ? Math.round((count / totalConversations) * 100)
            : 0,
      }));

    return {
      totalConversations,
      voiceConversations,
      chatConversations,
      hybridConversations,
      totalMessages,
      totalMeetings,
      topInterests,
    };
  }

  async updateForUser(
    userId: string,
    dto: UpdateAssistantDto,
  ): Promise<SafeAssistantResponse> {
    const current = await this.prisma.assistant.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    if (!current) {
      throw new NotFoundException('Assistant configuration not found.');
    }

    const nextSlug = dto.slug ? dto.slug.trim().toLowerCase() : current.slug;
    if (nextSlug !== current.slug) {
      if (RESERVED_SLUGS.has(nextSlug)) {
        throw new BadRequestException(
          `The slug "${nextSlug}" is reserved. Please choose another URL slug.`,
        );
      }
      const conflict = await this.prisma.assistant.findUnique({
        where: { slug: nextSlug },
        select: { id: true },
      });
      if (conflict && conflict.id !== current.id) {
        throw new ConflictException(
          `The hosted link "/a/${nextSlug}" is already taken.`,
        );
      }
    }

    const normalizedDomains =
      dto.allowedDomains !== undefined
        ? this.normalizeDomains(dto.allowedDomains)
        : current.allowedDomains;

    const mergedServices =
      dto.services !== undefined
        ? dto.services
        : this.parseJsonArray<CompanyServiceItem>(current.services);
    const mergedFaqs =
      dto.faqs !== undefined
        ? dto.faqs
        : this.parseJsonArray<CompanyFaqItem>(current.faqs);
    const mergedRules =
      dto.aiRules !== undefined
        ? dto.aiRules.map((r) => r.trim()).filter(Boolean)
        : current.aiRules;

    const mergedBrandName =
      dto.brandName !== undefined ? dto.brandName.trim() : current.brandName;
    const mergedWebsiteUrl =
      dto.websiteUrl !== undefined
        ? dto.websiteUrl.trim() || null
        : current.websiteUrl;
    const mergedSummary =
      dto.companySummary !== undefined
        ? dto.companySummary.trim()
        : current.companySummary;
    const mergedLocation =
      dto.location !== undefined ? dto.location.trim() : current.location;
    const mergedHours =
      dto.workingHours !== undefined
        ? dto.workingHours.trim()
        : current.workingHours;
    const mergedContactEmail =
      dto.contactEmail !== undefined
        ? dto.contactEmail.trim()
        : current.contactEmail;
    const mergedContactPhone =
      dto.contactPhone !== undefined
        ? dto.contactPhone.trim()
        : current.contactPhone;
    const mergedTimezone =
      dto.timezone !== undefined ? dto.timezone.trim() : current.timezone;
    const mergedExtraNotes =
      dto.extraNotes !== undefined ? dto.extraNotes : current.extraNotes;
    const mergedBookingEnabled =
      dto.bookingEnabled !== undefined
        ? dto.bookingEnabled
        : current.bookingEnabled;
    const mergedBookingDuration =
      dto.bookingDurationMinutes !== undefined
        ? dto.bookingDurationMinutes
        : current.bookingDurationMinutes;

    const compiledPrompt = this.promptCompiler.compile({
      brandName: mergedBrandName,
      websiteUrl: mergedWebsiteUrl,
      companySummary: mergedSummary,
      location: mergedLocation,
      workingHours: mergedHours,
      contactEmail: mergedContactEmail,
      contactPhone: mergedContactPhone,
      timezone: mergedTimezone,
      services: mergedServices,
      faqs: mergedFaqs,
      aiRules: mergedRules,
      extraNotes: mergedExtraNotes,
      bookingEnabled: mergedBookingEnabled,
      bookingDurationMinutes: mergedBookingDuration,
    });

    const smtpPasswordEncrypted =
      dto.smtpPassword && dto.smtpPassword.trim().length > 0
        ? this.cryptoService.encrypt(dto.smtpPassword.trim())
        : current.smtpPasswordEncrypted;

    const updated = await this.prisma.assistant.update({
      where: { id: current.id },
      data: {
        brandName: mergedBrandName,
        slug: nextSlug,
        voiceName: dto.voiceName ?? current.voiceName,
        websiteUrl: mergedWebsiteUrl,
        companySummary: mergedSummary,
        location: mergedLocation,
        workingHours: mergedHours,
        contactEmail: mergedContactEmail,
        contactPhone: mergedContactPhone,
        timezone: mergedTimezone,
        services: mergedServices as unknown as Prisma.InputJsonValue,
        faqs: mergedFaqs as unknown as Prisma.InputJsonValue,
        aiRules: mergedRules,
        extraNotes: mergedExtraNotes,
        compiledPrompt,
        bookingEnabled: mergedBookingEnabled,
        bookingDays: dto.bookingDays ?? current.bookingDays,
        bookingStartTime: dto.bookingStartTime ?? current.bookingStartTime,
        bookingEndTime: dto.bookingEndTime ?? current.bookingEndTime,
        bookingDurationMinutes: mergedBookingDuration,
        staticMeetingUrl:
          dto.staticMeetingUrl !== undefined
            ? dto.staticMeetingUrl.trim() || null
            : current.staticMeetingUrl,
        emailMode: dto.emailMode ?? current.emailMode,
        notificationEmail:
          dto.notificationEmail !== undefined
            ? dto.notificationEmail.trim()
            : current.notificationEmail,
        smtpHost:
          dto.smtpHost !== undefined
            ? dto.smtpHost.trim() || null
            : current.smtpHost,
        smtpPort: dto.smtpPort !== undefined ? dto.smtpPort : current.smtpPort,
        smtpUser:
          dto.smtpUser !== undefined
            ? dto.smtpUser.trim() || null
            : current.smtpUser,
        smtpPasswordEncrypted,
        allowedDomains: normalizedDomains,
        isActive: dto.isActive !== undefined ? dto.isActive : current.isActive,
      },
    });

    this.tenantCache.invalidate(updated, current.slug);
    this.logger.log(
      `Updated assistant ${updated.id} (slug=${updated.slug}, promptChars=${compiledPrompt.length})`,
    );

    return this.toSafeResponse(updated);
  }

  async sendTestEmail(
    userId: string,
    dto: TestEmailDto,
  ): Promise<EmailDeliveryResult> {
    const assistant = await this.prisma.assistant.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    if (!assistant) {
      throw new NotFoundException('Assistant configuration not found.');
    }

    const recipientEmail =
      dto.toEmail?.trim() ||
      assistant.notificationEmail.trim() ||
      assistant.contactEmail.trim();

    if (!recipientEmail) {
      throw new BadRequestException(
        'Please set a Notification Email before sending a test email.',
      );
    }

    const tomorrow = new Date(Date.now() + 86_400_000);
    const preferredDate = tomorrow.toISOString().slice(0, 10);

    return this.emailDelivery.sendBookingConfirmation({
      assistant,
      recipientName: 'Test Visitor',
      recipientEmail,
      topic: 'White-Label Booking Test',
      preferredDate,
      preferredTime: assistant.bookingStartTime || '11:00',
      meetingLink: assistant.staticMeetingUrl,
      meetingUid: `test-${Date.now()}`,
    });
  }

  async resolveByIdentifier(identifier?: string | null): Promise<Assistant | null> {
    const cleaned = identifier?.trim();
    if (!cleaned) {
      return this.resolveDefaultAssistant();
    }

    const cached = cleaned.startsWith('pk_live_')
      ? this.tenantCache.getByPublicKey(cleaned)
      : this.tenantCache.getBySlug(cleaned) ?? this.tenantCache.getById(cleaned);
    if (cached) return cached;

    const assistant = await this.prisma.assistant.findFirst({
      where: cleaned.startsWith('pk_live_')
        ? { publicKey: cleaned }
        : { OR: [{ slug: cleaned.toLowerCase() }, { id: cleaned }] },
    });

    if (assistant) {
      this.tenantCache.set(assistant);
    }
    return assistant;
  }

  async resolveDefaultAssistant(): Promise<Assistant | null> {
    const cached = this.tenantCache.getBySlug('velotexa');
    if (cached) return cached;

    const assistant =
      (await this.prisma.assistant.findUnique({
        where: { slug: 'velotexa' },
      })) ??
      (await this.prisma.assistant.findFirst({
        orderBy: { createdAt: 'asc' },
      }));

    if (assistant) {
      this.tenantCache.set(assistant);
    }
    return assistant;
  }

  async getPublicByIdentifier(
    identifier: string,
    origin?: string,
  ): Promise<PublicAssistantInfo> {
    const assistant = await this.resolveByIdentifier(identifier);
    if (!assistant) {
      throw new NotFoundException('Assistant not found.');
    }
    if (!this.isOriginAllowed(assistant, origin)) {
      throw new ForbiddenException(
        'This domain is not authorized to use this assistant.',
      );
    }

    return {
      id: assistant.id,
      brandName: assistant.brandName,
      slug: assistant.slug,
      voiceName: assistant.voiceName,
      bookingEnabled: assistant.bookingEnabled,
      bookingDurationMinutes: assistant.bookingDurationMinutes,
      timezone: assistant.timezone,
      isActive: assistant.isActive,
      allowedDomains: assistant.allowedDomains,
    };
  }

  isOriginAllowed(assistant: Assistant, originHeader?: string): boolean {
    if (!originHeader) return true; // Direct non-browser / server-to-server requests
    let hostname: string;
    let host: string;
    try {
      const parsed = new URL(originHeader);
      hostname = parsed.hostname.toLowerCase();
      host = parsed.host.toLowerCase();
    } catch {
      return false;
    }

    // Always allow platform host
    if (hostname === 'voice.velotexa.com') {
      return true;
    }

    if (assistant.allowedDomains.length === 0) {
      return true;
    }

    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    const stripped = hostname.replace(/^www\./, '');

    return assistant.allowedDomains.some((allowed) => {
      const normalized = allowed.toLowerCase().trim();
      if (!normalized) return false;

      // Exact host+port match (e.g. localhost:5173 or 127.0.0.1:3000)
      if (normalized.includes(':')) {
        return host === normalized;
      }

      // Bare localhost / 127.0.0.1 matches any port on that local loopback host
      if (isLocalHost && (normalized === 'localhost' || normalized === '127.0.0.1')) {
        return hostname === normalized;
      }

      const normalizedBare = normalized.replace(/^www\./, '');
      return hostname === normalizedBare || stripped === normalizedBare;
    });
  }

  normalizeDomains(domains: string[]): string[] {
    const set = new Set<string>();
    for (const raw of domains) {
      const withoutProto = raw
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '');
      if (!withoutProto) continue;

      const isLocal =
        withoutProto.startsWith('localhost') ||
        withoutProto.startsWith('127.0.0.1');

      // Preserve explicit port for localhost/127.0.0.1 (e.g. localhost:5173),
      // strip port for standard public domains
      const cleaned = isLocal
        ? withoutProto
        : withoutProto.replace(/:\d+$/, '');

      if (cleaned) set.add(cleaned);
    }
    return Array.from(set);
  }

  private parseJsonArray<T>(value: unknown): T[] {
    return Array.isArray(value) ? (value as T[]) : [];
  }

  private toSafeResponse(assistant: Assistant): SafeAssistantResponse {
    return {
      id: assistant.id,
      brandName: assistant.brandName,
      slug: assistant.slug,
      publicKey: assistant.publicKey,
      voiceName: assistant.voiceName,
      websiteUrl: assistant.websiteUrl ?? '',
      companySummary: assistant.companySummary,
      location: assistant.location,
      workingHours: assistant.workingHours,
      contactEmail: assistant.contactEmail,
      contactPhone: assistant.contactPhone,
      timezone: assistant.timezone,
      services: this.parseJsonArray<CompanyServiceItem>(assistant.services),
      faqs: this.parseJsonArray<CompanyFaqItem>(assistant.faqs),
      aiRules: assistant.aiRules,
      extraNotes: assistant.extraNotes,
      compiledPromptLength: assistant.compiledPrompt.length,
      bookingEnabled: assistant.bookingEnabled,
      bookingDays: assistant.bookingDays,
      bookingStartTime: assistant.bookingStartTime,
      bookingEndTime: assistant.bookingEndTime,
      bookingDurationMinutes: assistant.bookingDurationMinutes,
      staticMeetingUrl: assistant.staticMeetingUrl ?? '',
      emailMode:
        assistant.emailMode === EmailDeliveryMode.CUSTOM_SMTP
          ? 'custom_smtp'
          : 'platform',
      notificationEmail: assistant.notificationEmail,
      smtpHost: assistant.smtpHost ?? '',
      smtpPort: assistant.smtpPort ? String(assistant.smtpPort) : '465',
      smtpUser: assistant.smtpUser ?? '',
      hasSmtpPassword: Boolean(assistant.smtpPasswordEncrypted),
      allowedDomains: assistant.allowedDomains,
      isActive: assistant.isActive,
    };
  }
}
