import type { DocumentRole, DocumentRow, ProfileRow } from '../types/database';
import { supabase } from './supabase';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight in-memory TTL cache with stale-while-revalidate lookup and
 * single-flight request deduplication. Strictly scoped to the active browser
 * session and cleared on sign-out / account switch.
 */
export class TtlCache<T> {
  private readonly ttlMs: number;
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private generation = 0;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  getFresh(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) return undefined;
    return entry.value;
  }

  getStale(key: string): { value: T; isFresh: boolean } | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    return { value: entry.value, isFresh: Date.now() <= entry.expiresAt };
  }

  set(key: string, value: T): void {
    this.entries.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  invalidate(key?: string): void {
    this.generation += 1;
    if (key === undefined) {
      this.entries.clear();
      this.inFlight.clear();
    } else {
      this.entries.delete(key);
      this.inFlight.delete(key);
    }
  }

  async getOrLoad(key: string, loader: () => Promise<T>, options?: { force?: boolean }): Promise<T> {
    if (!options?.force) {
      const fresh = this.getFresh(key);
      if (fresh !== undefined) return fresh;

      const existingPromise = this.inFlight.get(key);
      if (existingPromise) return existingPromise;
    }

    const capturedGeneration = this.generation;
    const promise = loader()
      .then((value) => {
        if (this.generation === capturedGeneration && this.inFlight.get(key) === promise) {
          this.set(key, value);
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }
}

export interface CachedDashboardDocItem {
  doc: Omit<DocumentRow, 'content'>;
  owner: ProfileRow;
  role: DocumentRole;
  shareCount: number;
}

// 30s TTL for workspace directory metadata shared across Dashboard & drawers.
export const profilesDirectoryCache = new TtlCache<ProfileRow[]>(30_000);

// 20s TTL for dashboard list metadata keyed strictly by userId (never caches doc body content!).
export const dashboardListCache = new TtlCache<CachedDashboardDocItem[]>(20_000);

export function clearAllClientCaches(): void {
  profilesDirectoryCache.invalidate();
  dashboardListCache.invalidate();
}

export async function fetchProfilesDirectory(options?: { force?: boolean }): Promise<ProfileRow[]> {
  if (!supabase) return [];
  return profilesDirectoryCache.getOrLoad(
    'directory',
    async () => {
      const { data, error } = await supabase!
        .from('profiles')
        .select('id, email, full_name, avatar_color, created_at')
        .order('full_name', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    options,
  );
}
