import type { MappedVoiceError, VoiceErrorCode } from './voice.types.js';

/**
 * Translates raw Gemini / WebSocket error strings into clear, user-friendly
 * messages and error codes that the frontend can display cleanly.
 */
export function mapGeminiError(
  rawError: string,
  fallbackCode: VoiceErrorCode = 'GEMINI_SESSION_ERROR',
): MappedVoiceError {
  const lower = rawError.toLowerCase();

  if (
    lower.includes('api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission denied')
  ) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Gemini API key was rejected. Please verify GEMINI_API_KEY in the server .env file.',
    };
  }

  if (
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('429')
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      message:
        'AI voice rate limit or quota reached. Please wait a moment and try again.',
    };
  }

  if (
    lower.includes('not found') ||
    lower.includes('404') ||
    lower.includes('unsupported model') ||
    lower.includes('not supported for bidigeneratecontent')
  ) {
    return {
      code: 'MODEL_NOT_FOUND',
      message:
        'Configured Gemini Live model is unavailable or unsupported for this API key.',
    };
  }

  return {
    code: fallbackCode,
    message: rawError || 'Voice connection was interrupted. Please try again.',
  };
}
