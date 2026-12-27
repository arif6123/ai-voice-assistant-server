import { Injectable } from '@nestjs/common';
import type { Assistant } from '../generated/prisma/client.js';

interface CacheEntry {
  data: Assistant;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 60_000;
const MAX_ENTRIES = 500;

@Injectable()
export class TenantCacheService {
  private readonly store = new Map<string, CacheEntry>();

  get(key: string): Assistant | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.data;
  }

  getById(id: string): Assistant | null {
    return this.get(`id:${id}`);
  }

  getBySlug(slug: string): Assistant | null {
    return this.get(`slug:${slug.toLowerCase()}`);
  }

  getByPublicKey(publicKey: string): Assistant | null {
    return this.get(`key:${publicKey}`);
  }

  set(assistant: Assistant, ttlMs = DEFAULT_TTL_MS): void {
    const expiresAt = Date.now() + ttlMs;
    this.putKey(`id:${assistant.id}`, assistant, expiresAt);
    this.putKey(`slug:${assistant.slug.toLowerCase()}`, assistant, expiresAt);
    this.putKey(`key:${assistant.publicKey}`, assistant, expiresAt);
  }

  invalidate(
    assistant: Pick<Assistant, 'id' | 'slug' | 'publicKey'>,
    previousSlug?: string,
  ): void {
    this.store.delete(`id:${assistant.id}`);
    this.store.delete(`slug:${assistant.slug.toLowerCase()}`);
    this.store.delete(`key:${assistant.publicKey}`);
    if (previousSlug && previousSlug !== assistant.slug) {
      this.store.delete(`slug:${previousSlug.toLowerCase()}`);
    }
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }

  private putKey(key: string, data: Assistant, expiresAt: number): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= MAX_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { data, expiresAt });
  }
}
