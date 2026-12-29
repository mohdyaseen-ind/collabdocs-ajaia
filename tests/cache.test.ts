import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TtlCache,
  clearAllClientCaches,
  dashboardListCache,
  profilesDirectoryCache,
} from '../src/lib/cache';

describe('TtlCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearAllClientCaches();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearAllClientCaches();
  });

  it('deduplicates concurrent in-flight loads for the same key', async () => {
    const cache = new TtlCache<string>(10_000);
    let calls = 0;
    const loader = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 50));
      return 'value-1';
    };

    const p1 = cache.getOrLoad('k', loader);
    const p2 = cache.getOrLoad('k', loader);
    await vi.advanceTimersByTimeAsync(50);

    expect(await p1).toBe('value-1');
    expect(await p2).toBe('value-1');
    expect(calls).toBe(1);
  });

  it('serves stale values after TTL expiry while marking isFresh false', async () => {
    const cache = new TtlCache<number>(1_000);
    cache.set('u1', 42);

    expect(cache.getFresh('u1')).toBe(42);
    expect(cache.getStale('u1')).toEqual({ value: 42, isFresh: true });

    await vi.advanceTimersByTimeAsync(1_500);
    expect(cache.getFresh('u1')).toBeUndefined();
    expect(cache.getStale('u1')).toEqual({ value: 42, isFresh: false });
  });

  it('isolates cached entries by userId key and clears all on sign-out', () => {
    dashboardListCache.set('alice', []);
    dashboardListCache.set('bob', []);
    profilesDirectoryCache.set('directory', []);

    expect(dashboardListCache.getFresh('alice')).toEqual([]);
    expect(dashboardListCache.getFresh('bob')).toEqual([]);

    dashboardListCache.invalidate('alice');
    expect(dashboardListCache.getFresh('alice')).toBeUndefined();
    expect(dashboardListCache.getFresh('bob')).toEqual([]);

    clearAllClientCaches();
    expect(dashboardListCache.getFresh('bob')).toBeUndefined();
    expect(profilesDirectoryCache.getFresh('directory')).toBeUndefined();
  });
});
