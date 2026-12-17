import { mapGeminiError } from './voice-error.mapper.js';

describe('mapGeminiError', () => {
  it('maps 401/403 API key errors to INVALID_API_KEY', () => {
    const result = mapGeminiError('403 Permission denied: API key not valid');
    expect(result.code).toBe('INVALID_API_KEY');
  });

  it('maps 429 quota errors to QUOTA_EXCEEDED', () => {
    const result = mapGeminiError('RESOURCE_EXHAUSTED: 429 rate limit');
    expect(result.code).toBe('QUOTA_EXCEEDED');
  });

  it('maps 404 model errors to MODEL_NOT_FOUND', () => {
    const result = mapGeminiError('Unexpected server response: 404');
    expect(result.code).toBe('MODEL_NOT_FOUND');
  });

  it('falls back cleanly for unknown errors', () => {
    const result = mapGeminiError('Socket reset', 'GEMINI_CONNECTION_FAILED');
    expect(result).toEqual({
      code: 'GEMINI_CONNECTION_FAILED',
      message: 'Socket reset',
    });
  });
});
