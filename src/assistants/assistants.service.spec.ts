import { describe, expect, it } from 'vitest';
import type { Assistant } from '../generated/prisma/client.js';
import { AssistantsService } from './assistants.service.js';

function createService(): AssistantsService {
  // Pure helper methods (normalizeDomains, isOriginAllowed) do not touch injected deps
  return new AssistantsService(
    null as never,
    null as never,
    null as never,
    null as never,
    null as never,
  );
}

function mockAssistant(allowedDomains: string[]): Assistant {
  return {
    id: 'ast_1',
    userId: 'usr_1',
    publicKey: 'pk_live_test',
    brandName: 'EduTech',
    slug: 'edutech',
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
    allowedDomains,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('AssistantsService domain normalization & origin matching', () => {
  const service = createService();

  it('preserves ports for localhost and 127.0.0.1 while stripping ports on public domains', () => {
    const result = service.normalizeDomains([
      'http://localhost:5173/',
      'https://127.0.0.1:3000/dashboard',
      'https://edu-tech-client-seven.vercel.app:443/about',
      '  LOCALHOST:5173  ',
    ]);

    expect(result).toEqual([
      'localhost:5173',
      '127.0.0.1:3000',
      'edu-tech-client-seven.vercel.app',
    ]);
  });

  it('matches exact localhost ports and rejects unlisted ports', () => {
    const assistant = mockAssistant([
      'localhost:5173',
      'edu-tech-client-seven.vercel.app',
    ]);

    expect(service.isOriginAllowed(assistant, 'http://localhost:5173')).toBe(
      true,
    );
    expect(service.isOriginAllowed(assistant, 'http://localhost:9999')).toBe(
      false,
    );
    expect(
      service.isOriginAllowed(
        assistant,
        'https://edu-tech-client-seven.vercel.app',
      ),
    ).toBe(true);
    expect(service.isOriginAllowed(assistant, 'https://evil-site.com')).toBe(
      false,
    );
  });

  it('allows any port when bare localhost is listed', () => {
    const assistant = mockAssistant(['localhost']);
    expect(service.isOriginAllowed(assistant, 'http://localhost:3000')).toBe(
      true,
    );
    expect(service.isOriginAllowed(assistant, 'http://localhost:5173')).toBe(
      true,
    );
  });
});
