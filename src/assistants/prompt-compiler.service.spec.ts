import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  MAX_COMPILED_PROMPT_CHARS,
  PromptCompilerService,
} from './prompt-compiler.service.js';

describe('PromptCompilerService', () => {
  const compiler = new PromptCompilerService();

  it('compiles structured company knowledge into a clean prompt', () => {
    const prompt = compiler.compile({
      brandName: 'Velotexa IT Solution',
      websiteUrl: 'https://velotexa.com',
      companySummary: 'We build custom web and AI apps.',
      location: 'Dhaka',
      workingHours: 'Sun-Thu 10-7',
      contactEmail: 'hello@velotexa.com',
      contactPhone: '+8801700000000',
      timezone: 'Asia/Dhaka',
      services: [
        {
          id: '1',
          name: 'Web Development',
          timeline: '2-4 weeks',
          description: 'Next.js and NestJS platforms.',
        },
      ],
      faqs: [
        {
          id: '1',
          question: 'How does pricing work?',
          answer: 'We offer a free discovery call.',
        },
      ],
      aiRules: ['Never invent prices.'],
      extraNotes: 'Custom note.',
      bookingEnabled: true,
      bookingDurationMinutes: 30,
    });

    expect(prompt).toContain('Velotexa IT Solution');
    expect(prompt).toContain('Web Development');
    expect(prompt).toContain('How does pricing work?');
    expect(prompt).toContain('Never invent prices.');
    expect(prompt).toContain('open_booking_form');
    expect(prompt).toContain('Custom note.');
  });

  it('rejects prompts exceeding the 12,000 character ceiling', () => {
    expect(() =>
      compiler.compile({
        brandName: 'Huge Corp',
        companySummary: 'Summary',
        location: '',
        workingHours: '',
        contactEmail: '',
        contactPhone: '',
        timezone: 'UTC',
        services: [],
        faqs: [],
        aiRules: [],
        extraNotes: 'x'.repeat(MAX_COMPILED_PROMPT_CHARS + 500),
        bookingEnabled: false,
        bookingDurationMinutes: 30,
      }),
    ).toThrow(BadRequestException);
  });
});
