import { mapVoiceProviderError } from './voice-error.mapper.js';

describe('mapVoiceProviderError', () => {
  it('maps 401/403 API key errors to INVALID_API_KEY', () => {
    const result = mapVoiceProviderError(
      '403 Permission denied: API key not valid',
    );
    expect(result.code).toBe('INVALID_API_KEY');
  });

  it('maps 429 quota errors to QUOTA_EXCEEDED', () => {
    const result = mapVoiceProviderError('RESOURCE_EXHAUSTED: 429 rate limit');
    expect(result.code).toBe('QUOTA_EXCEEDED');
  });

  it('maps 404 model errors to MODEL_NOT_FOUND', () => {
    const result = mapVoiceProviderError('Unexpected server response: 404');
    expect(result.code).toBe('MODEL_NOT_FOUND');
  });

  it('falls back cleanly for unknown errors', () => {
    const result = mapVoiceProviderError('Socket reset', 'AI_CONNECTION_FAILED');
    expect(result).toEqual({
      code: 'AI_CONNECTION_FAILED',
      message: 'Socket reset',
    });
  });
});
