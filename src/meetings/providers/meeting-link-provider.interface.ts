import type { MeetingStatus } from '../../generated/prisma/client.js';

/** DI injection token for the active meeting link provider adapter (Cal.com, Zoom, or None) */
export const MEETING_LINK_PROVIDER = Symbol('MEETING_LINK_PROVIDER');

/** Single available time slot returned to the frontend inline booking card */
export interface AvailableSlot {
  startIso: string;
  label: string;
}

/** Normalized input passed to any meeting link provider adapter */
export interface CreateMeetingLinkInput {
  clientName: string;
  clientEmail: string;
  preferredDate: string;
  preferredTime: string;
  /** Optional exact ISO slot timestamp returned by getAvailableSlots() */
  startIso?: string;
  timezone: string;
  topic: string;
  notes?: string;
}

/** Normalized result returned by any meeting link provider adapter */
export interface CreateMeetingLinkResult {
  meetingLink: string | null;
  status: MeetingStatus;
  externalBookingId?: string;
}

/**
 * Contract that every calendar/meeting-link provider (Cal.com, Zoom, Google Calendar, None)
 * implements so MeetingsService stays 100% vendor-agnostic.
 */
export interface MeetingLinkProvider {
  readonly name: string;
  isConfigured(): boolean;
  getAvailableSlots?(
    date: string,
    timeZone: string,
  ): Promise<{ slots: AvailableSlot[]; source: 'calcom' | 'fallback'; timeZone: string }>;
  createMeetingLink(
    input: CreateMeetingLinkInput,
  ): Promise<CreateMeetingLinkResult>;
}

