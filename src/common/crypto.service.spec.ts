import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { CryptoService } from './crypto.service.js';

describe('CryptoService', () => {
  const config = new ConfigService({
    ENCRYPTION_KEY:
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const cryptoService = new CryptoService(config);

  it('encrypts and decrypts plaintext accurately', () => {
    const secret = 'my-smtp-app-password-123!';
    const encrypted = cryptoService.encrypt(secret);

    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(cryptoService.decrypt(encrypted)).toBe(secret);
  });

  it('produces unique ciphertexts for identical plaintext', () => {
    const a = cryptoService.encrypt('same-secret');
    const b = cryptoService.encrypt('same-secret');
    expect(a).not.toBe(b);
  });

  it('rejects tampered payloads', () => {
    const encrypted = cryptoService.encrypt('secret');
    const [iv, tag, data] = encrypted.split(':');
    const tampered = `${iv}:${tag}:${data.slice(0, -2)}00`;
    expect(() => cryptoService.decrypt(tampered)).toThrow();
  });
});
