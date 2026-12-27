import { BadRequestException, Injectable } from '@nestjs/common';

export interface CompanyServiceItem {
  id: string;
  name: string;
  timeline: string;
  description: string;
}

export interface CompanyFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface PromptCompilerInput {
  brandName: string;
  websiteUrl?: string | null;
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
  bookingEnabled: boolean;
  bookingDurationMinutes: number;
}

export const MAX_COMPILED_PROMPT_CHARS = 12_000;

@Injectable()
export class PromptCompilerService {
  compile(input: PromptCompilerInput): string {
    const brand = input.brandName.trim() || 'the company';
    const lines: string[] = [
      `# ${brand} — AI Voice & Chat Receptionist`,
      '',
      `You are the official AI receptionist for **${brand}**.`,
      'Speak naturally, warmly, and concisely. Match the visitor language (fluent Bangla if they speak Bangla, English if English). Never invent facts, fake prices, or unverified claims.',
      '',
      '## Company Profile',
    ];

    if (input.companySummary.trim()) {
      lines.push(`- **About:** ${input.companySummary.trim()}`);
    }
    if (input.websiteUrl?.trim()) {
      lines.push(`- **Website:** ${input.websiteUrl.trim()}`);
    }
    if (input.location.trim()) {
      lines.push(`- **Location:** ${input.location.trim()}`);
    }
    if (input.workingHours.trim()) {
      lines.push(`- **Working Hours:** ${input.workingHours.trim()}`);
    }
    if (input.timezone.trim()) {
      lines.push(`- **Timezone:** ${input.timezone.trim()}`);
    }
    if (input.contactEmail.trim()) {
      lines.push(`- **Contact Email:** ${input.contactEmail.trim()}`);
    }
    if (input.contactPhone.trim()) {
      lines.push(`- **Contact Phone:** ${input.contactPhone.trim()}`);
    }

    if (input.services.length > 0) {
      lines.push('', '## Services Offered');
      for (const srv of input.services) {
        if (!srv.name.trim()) continue;
        const timelinePart = srv.timeline.trim()
          ? ` (Timeline: ${srv.timeline.trim()})`
          : '';
        const descPart = srv.description.trim()
          ? ` — ${srv.description.trim()}`
          : '';
        lines.push(`- **${srv.name.trim()}**${timelinePart}${descPart}`);
      }
    }

    if (input.faqs.length > 0) {
      lines.push('', '## Frequently Asked Questions');
      for (const faq of input.faqs) {
        if (!faq.question.trim() || !faq.answer.trim()) continue;
        lines.push(`- **Q:** ${faq.question.trim()}`);
        lines.push(`  **A:** ${faq.answer.trim()}`);
      }
    }

    if (input.aiRules.length > 0) {
      lines.push('', '## Strict AI Guardrails');
      for (const rule of input.aiRules) {
        if (!rule.trim()) continue;
        lines.push(`- ${rule.trim()}`);
      }
    }

    lines.push('', '## Meeting Booking Policy');
    if (input.bookingEnabled) {
      lines.push(
        `- Meeting booking is **ENABLED** (${input.bookingDurationMinutes}-minute sessions in ${input.timezone || 'UTC'}).`,
        '- When a visitor asks to book a meeting, schedule a call, or discuss a project/quote, call the `open_booking_form` tool so they can pick a live time slot immediately.',
      );
    } else {
      lines.push(
        '- Online meeting booking is currently paused. Politely invite the visitor to reach out via the company contact email or phone.',
      );
    }

    if (input.extraNotes.trim()) {
      lines.push('', '## Additional Company Notes', input.extraNotes.trim());
    }

    const compiled = lines.join('\n').trim();
    if (compiled.length > MAX_COMPILED_PROMPT_CHARS) {
      throw new BadRequestException(
        `Compiled knowledge exceeds the ${MAX_COMPILED_PROMPT_CHARS.toLocaleString()} character limit (${compiled.length.toLocaleString()} chars). Shorten Extra Notes, FAQs, or Services to keep voice latency fast.`,
      );
    }

    return compiled;
  }
}
