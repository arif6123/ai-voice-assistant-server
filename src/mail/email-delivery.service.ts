import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { CryptoService } from '../common/crypto.service.js';
import type { Assistant } from '../generated/prisma/client.js';
import { EmailDeliveryMode } from '../generated/prisma/enums.js';
import { IcsGeneratorService } from './ics-generator.service.js';

export interface BookingEmailPayload {
  assistant: Assistant;
  recipientName: string;
  recipientEmail: string;
  topic: string;
  preferredDate: string;
  preferredTime: string;
  meetingLink?: string | null;
  meetingUid: string;
}

export interface EmailDeliveryResult {
  sent: boolean;
  modeUsed: 'PLATFORM' | 'CUSTOM_SMTP' | 'PREVIEW_LOG';
  fallbackUsed: boolean;
  message: string;
}

@Injectable()
export class EmailDeliveryService {
  private readonly logger = new Logger(EmailDeliveryService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly icsGenerator: IcsGeneratorService,
  ) {}

  async sendBookingConfirmation(
    payload: BookingEmailPayload,
  ): Promise<EmailDeliveryResult> {
    const { assistant } = payload;
    const brandName = assistant.brandName.trim() || 'Company Receptionist';
    const replyTo =
      assistant.notificationEmail.trim() ||
      assistant.contactEmail.trim() ||
      this.getPlatformFromEmail();
    const meetingUrl =
      payload.meetingLink?.trim() || assistant.staticMeetingUrl?.trim() || null;

    const startDate = this.parseBookingStart(
      payload.preferredDate,
      payload.preferredTime,
    );

    const icsContent = this.icsGenerator.generate({
      uid: payload.meetingUid,
      title: `${brandName} — ${payload.topic}`,
      description: `Scheduled meeting with ${brandName}.${meetingUrl ? `\nJoin link: ${meetingUrl}` : ''}`,
      startDate,
      durationMinutes: assistant.bookingDurationMinutes,
      organizerName: brandName,
      organizerEmail: replyTo,
      attendeeName: payload.recipientName,
      attendeeEmail: payload.recipientEmail,
      meetingUrl,
    });

    const subject = `Meeting Confirmed with ${brandName} (${assistant.bookingDurationMinutes} min)`;
    const html = this.buildHtmlEmail({
      brandName,
      recipientName: payload.recipientName,
      topic: payload.topic,
      preferredDate: payload.preferredDate,
      preferredTime: payload.preferredTime,
      timezone: assistant.timezone,
      durationMinutes: assistant.bookingDurationMinutes,
      meetingUrl,
    });

    // Try Custom Company SMTP first when configured
    if (
      assistant.emailMode === EmailDeliveryMode.CUSTOM_SMTP &&
      assistant.smtpHost &&
      assistant.smtpPort &&
      assistant.smtpUser &&
      assistant.smtpPasswordEncrypted
    ) {
      try {
        const decryptedPass = this.cryptoService.decrypt(
          assistant.smtpPasswordEncrypted,
        );
        const transporter = nodemailer.createTransport({
          host: assistant.smtpHost,
          port: assistant.smtpPort,
          secure: assistant.smtpPort === 465,
          auth: {
            user: assistant.smtpUser,
            pass: decryptedPass,
          },
          connectionTimeout: 10_000,
        });

        await transporter.sendMail({
          from: `"${brandName}" <${assistant.smtpUser}>`,
          to: payload.recipientEmail,
          replyTo,
          subject,
          html,
          attachments: [
            {
              filename: 'invite.ics',
              content: icsContent,
              contentType: 'text/calendar; charset=utf-8; method=REQUEST',
            },
          ],
        });

        return {
          sent: true,
          modeUsed: 'CUSTOM_SMTP',
          fallbackUsed: false,
          message: `Confirmation sent via ${assistant.smtpHost} to ${payload.recipientEmail}.`,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'SMTP error';
        this.logger.warn(
          `Custom SMTP failed for assistant ${assistant.id} (${reason}); falling back to Platform Verified Email.`,
        );
        return this.sendViaPlatform({
          brandName,
          to: payload.recipientEmail,
          replyTo,
          subject,
          html,
          icsContent,
          fallbackUsed: true,
        });
      }
    }

    return this.sendViaPlatform({
      brandName,
      to: payload.recipientEmail,
      replyTo,
      subject,
      html,
      icsContent,
      fallbackUsed: false,
    });
  }

  private async sendViaPlatform(params: {
    brandName: string;
    to: string;
    replyTo: string;
    subject: string;
    html: string;
    icsContent: string;
    fallbackUsed: boolean;
  }): Promise<EmailDeliveryResult> {
    const host = this.configService.get<string>('PLATFORM_SMTP_HOST')?.trim();
    const port = Number(
      this.configService.get<string>('PLATFORM_SMTP_PORT') ?? 465,
    );
    const user = this.configService.get<string>('PLATFORM_SMTP_USER')?.trim();
    const pass = this.configService.get<string>('PLATFORM_SMTP_PASS')?.trim();
    const fromEmail = this.getPlatformFromEmail();

    if (!host || !user || !pass) {
      this.logger.log(
        `[DEV EMAIL PREVIEW] From="${params.brandName}" <${fromEmail}> To=${params.to} Reply-To=${params.replyTo} Subject="${params.subject}" (invite.ics attached)`,
      );
      return {
        sent: true,
        modeUsed: 'PREVIEW_LOG',
        fallbackUsed: params.fallbackUsed,
        message: `Platform SMTP not configured locally — logged white-label email preview for ${params.to}.`,
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        connectionTimeout: 10_000,
      });

      await transporter.sendMail({
        from: `"${params.brandName}" <${fromEmail}>`,
        to: params.to,
        replyTo: params.replyTo,
        subject: params.subject,
        html: params.html,
        attachments: [
          {
            filename: 'invite.ics',
            content: params.icsContent,
            contentType: 'text/calendar; charset=utf-8; method=REQUEST',
          },
        ],
      });

      return {
        sent: true,
        modeUsed: 'PLATFORM',
        fallbackUsed: params.fallbackUsed,
        message: params.fallbackUsed
          ? `Custom SMTP failed; sent via Platform Verified Email to ${params.to}.`
          : `Confirmation sent via Platform Verified Email to ${params.to}.`,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Mail delivery error';
      this.logger.error(`Platform email delivery failed: ${reason}`);
      return {
        sent: false,
        modeUsed: 'PLATFORM',
        fallbackUsed: params.fallbackUsed,
        message: `Email delivery failed: ${reason}`,
      };
    }
  }

  private getPlatformFromEmail(): string {
    return (
      this.configService.get<string>('PLATFORM_FROM_EMAIL')?.trim() ||
      'bookings@velotexa.com'
    );
  }

  private parseBookingStart(dateStr: string, timeStr: string): Date {
    const isoCandidate = new Date(`${dateStr}T${timeStr.slice(0, 5)}:00Z`);
    if (!Number.isNaN(isoCandidate.getTime())) {
      return isoCandidate;
    }
    const fallback = new Date(`${dateStr} ${timeStr}`);
    return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
  }

  private buildHtmlEmail(p: {
    brandName: string;
    recipientName: string;
    topic: string;
    preferredDate: string;
    preferredTime: string;
    timezone: string;
    durationMinutes: number;
    meetingUrl: string | null;
  }): string {
    const joinBlock = p.meetingUrl
      ? `<p style="margin:20px 0;"><a href="${p.meetingUrl}" style="display:inline-block;background:#7C5CFF;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Join Video Meeting</a></p>`
      : '';
    return [
      `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#111827;">`,
      `<h2 style="margin:0 0 12px;">Meeting Confirmed with ${p.brandName}</h2>`,
      `<p>Hi ${p.recipientName},</p>`,
      `<p>Your <strong>${p.durationMinutes}-minute</strong> meeting is confirmed.</p>`,
      `<p><strong>Topic:</strong> ${p.topic}<br/><strong>Date:</strong> ${p.preferredDate}<br/><strong>Time:</strong> ${p.preferredTime} (${p.timezone})</p>`,
      joinBlock,
      `<p style="color:#6B7280;font-size:13px;">A calendar invite (<code>invite.ics</code>) is attached so you can add this event to Google Calendar, Outlook, or Apple Calendar in one click.</p>`,
      `</div>`,
    ].join('');
  }
}
