import { describe, expect, it } from 'vitest';
import type { Assistant } from '../generated/prisma/client.js';
import { TenantCacheService } from './tenant-cache.service.js';

function mockAssistant(overrides: Partial<Assistant> = {}): Assistant {
  return {
    id: 'ast_1',
    userId: 'usr_1',
    publicKey: 'pk_live_abc123',
    brandName: 'Velotexa',
    slug: 'velotexa',
    voiceName: 'Aoede',
    websiteUrl: null,
    companySummary: '',
    location: '',
    workingHours: '',
    contactEmail: '',
    contactPhone: '',
    timezone: 'Asia/Dhaka',
    services: [],
    faqs: [],
    aiRules: [],
    extraNotes: '',
    compiledPrompt: '',
    bookingEnabled: true,
    bookingDays: ['Sun', 'Mon'],
    bookingStartTime: '10:00',
    bookingEndTime: '18:00',
    bookingDurationMinutes: 30,
    staticMeetingUrl: null,
    emailMode: 'PLATFORM',
    notificationEmail: '',
    smtpHost: null,
    smtpPort: null,
    smtpUser: null,
    smtpPasswordEncrypted: null,
    allowedDomains: [],
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('TenantCacheService', () => {
  it('stores and retrieves by id, slug, and publicKey', () => {
    const cache = new TenantCacheService();
    const row = mockAssistant();
    cache.set(row);

    expect(cache.getById('ast_1')?.brandName).toBe('Velotexa');
    expect(cache.getBySlug('velotexa')?.id).toBe('ast_1');
    expect(cache.getByPublicKey('pk_live_abc123')?.slug).toBe('velotexa');
  });

  it('invalidates current and previous slugs cleanly', () => {
    const cache = new TenantCacheService();
    const row = mockAssistant({ slug: 'old-slug' });
    cache.set(row);

    const renamed = mockAssistant({ slug: 'new-slug' });
    cache.invalidate(renamed, 'old-slug');

    expect(cache.getById('ast_1')).toBeNull();
    expect(cache.getBySlug('old-slug')).toBeNull();
    expect(cache.getByPublicKey('pk_live_abc123')).toBeNull();
  });
});
