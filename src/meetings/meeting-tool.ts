import { Type, type FunctionDeclaration } from '@google/genai';

/**
 * Shared Gemini function-calling schema for booking a discovery call.
 * Reused by BOTH ChatService (text chat) and GeminiVoiceProvider (live voice)
 * so both channels collect identical fields and trigger the same MeetingsService.
 */
export const SCHEDULE_MEETING_TOOL: FunctionDeclaration = {
  name: 'schedule_meeting',
  description:
    'Book a discovery call / meeting once the visitor has confirmed their name, email address, preferred date, preferred time, and project topic.',
  parameters: {
    type: Type.OBJECT,
    required: [
      'clientName',
      'clientEmail',
      'preferredDate',
      'preferredTime',
      'topic',
    ],
    properties: {
      clientName: {
        type: Type.STRING,
        description: 'Full name of the visitor booking the meeting.',
      },
      clientEmail: {
        type: Type.STRING,
        description:
          'Confirmed email address where the Google Meet link and calendar invite will be sent.',
      },
      preferredDate: {
        type: Type.STRING,
        description:
          'Meeting date in strict YYYY-MM-DD format (e.g., 2026-12-22). Convert relative dates like "tomorrow" using Today\'s date.',
      },
      preferredTime: {
        type: Type.STRING,
        description:
          'Meeting start time in 24-hour HH:mm format (e.g., 15:00 for 3:00 PM, 10:30 for 10:30 AM).',
      },
      topic: {
        type: Type.STRING,
        description:
          'Short summary of what the visitor wants to discuss (e.g., "Shopify E-commerce Website").',
      },
      timezone: {
        type: Type.STRING,
        description:
          'Optional IANA timezone (e.g., "Asia/Dhaka", "America/New_York"). Omit if not specified by the visitor.',
      },
      clientPhone: {
        type: Type.STRING,
        description: 'Optional phone/WhatsApp number if shared by the visitor.',
      },
      notes: {
        type: Type.STRING,
        description: 'Optional extra requirements or project notes.',
      },
    },
  },
};
