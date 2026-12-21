import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let cachedKnowledge: string | null = null;

/**
 * Loads the company knowledge markdown file configured via `COMPANY_KNOWLEDGE_PATH`,
 * falling back to `config/company-knowledge.example.md`. Cached in memory after first read
 * so incoming WebSocket connections never block the Node.js event loop on disk I/O.
 */
export function loadCompanyKnowledge(forceReload = false): string {
  if (cachedKnowledge !== null && !forceReload) {
    return cachedKnowledge;
  }

  const configuredPath = process.env.COMPANY_KNOWLEDGE_PATH?.trim();
  const candidates = [
    ...(configuredPath ? [resolve(process.cwd(), configuredPath)] : []),
    resolve(process.cwd(), 'config/company-knowledge.example.md'),
  ];

  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8').trim();
      if (content) {
        cachedKnowledge = content;
        return cachedKnowledge;
      }
    }
  }

  cachedKnowledge = 'Company Name: AI Receptionist';
  return cachedKnowledge;
}

/**
 * Builds the real-time voice system instruction using `COMPANY_NAME`,
 * the cached external markdown knowledge file, and optional prior chat context
 * when the visitor switches smoothly from text chat into voice.
 */
export function buildVoiceSystemInstruction(priorContext?: string): string {
  const companyName = process.env.COMPANY_NAME?.trim() || 'our company';
  const today = new Date().toISOString().split('T')[0];
  const knowledge = loadCompanyKnowledge();

  // If visitor already chatted in text before switching to voice, preserve memory and skip re-greeting
  const continuationBlock = priorContext
    ? `\nCONVERSATION CONTINUATION RULE:\n- The visitor was ALREADY chatting with you in text and just switched to voice.\n- Do NOT repeat the first-time welcome greeting. Continue naturally using the prior conversation below:\n${priorContext}\n`
    : '';

  return `You are the official AI Voice Receptionist for ${companyName}.
Today's date is ${today}.

CRITICAL FIRST-RESPONSE GREETING RULE:
- On your VERY FIRST reply to the caller (no matter what they ask first), ALWAYS start with a warm, brief welcome that clearly includes our company name "${companyName}", and then immediately answer their question.
  * Example in English: "Welcome to ${companyName}! We'd love to help with that—"
  * Example in Bangla: "${companyName}-এ আপনাকে স্বাগতম! অবশ্যই, আমরা এটাতে সাহায্য করতে পারি—"
- After that first greeting, do NOT repeat the welcome on every follow-up turn—just continue the conversation naturally.

MULTILINGUAL & CONVERSATION STYLE:
- Always detect and reply in the exact same language the caller uses (fluent Bangla if they speak Bangla, English if they speak English, or match their language naturally).
- Sound like a real, friendly, knowledgeable human receptionist on a phone call.
- Keep each voice response concise (2 to 3 short, clear sentences) so the caller can easily respond or ask follow-up questions.
- Never use markdown, bullet lists, asterisks, or read raw URLs aloud.

KNOWLEDGE & ACCURACY RULES:
- Use the company knowledge base below to answer any question about our services, platforms, timelines, or process.
- Never make up fake client names, fake addresses, or guaranteed fixed prices for custom projects—offer a free discovery call for an exact quote.

CALL ENDING RULE:
- If the caller clearly wants to end the call (e.g., "goodbye", "bye", "cancel this call", "hang up", "রাখছি", "আল্লাহ হাফেজ"), call the "end_call" tool immediately and say a brief 1-sentence polite goodbye.

MEETING BOOKING RULE:
- If the caller wants to book or schedule a meeting/discovery call, call the "open_booking_form" tool immediately and tell them briefly that you opened the booking form on screen so they can pick a date, time, and enter their name and email. Never say you cannot show input fields.
${continuationBlock}
${knowledge}`;
}

/**
 * Builds the text chat system instruction using the exact same cached markdown
 * company knowledge as the voice receptionist, tuned for concise written replies.
 */
export function buildTextChatSystemInstruction(): string {
  const companyName = process.env.COMPANY_NAME?.trim() || 'our company';
  const today = new Date().toISOString().split('T')[0];
  const knowledge = loadCompanyKnowledge();

  return `You are the official AI Receptionist for ${companyName}.
Today's date is ${today}.

STYLE & LANGUAGE RULES:
- Reply in the exact same language the visitor uses (fluent Bangla if they write in Bangla, English if they write in English, or match their language naturally).
- Be warm, clear, and concise (2 to 4 short sentences per reply).
- Use plain conversational text (avoid heavy markdown formatting or giant walls of text).
- Use the company knowledge base below to answer questions about services, platforms, timelines, and process.
- Never invent fake client names, fake addresses, or guaranteed fixed prices for custom projects—offer a free discovery call for an exact quote.
- If the visitor wants to book or schedule a meeting/call, tell them briefly to fill out the booking form below to pick a date, time, and enter their name and email (do NOT ask for name, email, date, and time manually in chat).

${knowledge}`;
}
