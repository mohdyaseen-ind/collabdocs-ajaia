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

  it('prevents an in-flight load from repopulating the cache after clearAllClientCaches()', async () => {
    let resolveLoad!: (value: []) => void;
    const loader = () =>
      new Promise<[]>((resolve) => {
        resolveLoad = resolve;
      });

    const pending = dashboardListCache.getOrLoad('alice', loader);
    clearAllClientCaches();
    resolveLoad([]);

    expect(await pending).toEqual([]);
    expect(dashboardListCache.getFresh('alice')).toBeUndefined();
    expect(dashboardListCache.getStale('alice')).toBeUndefined();
  });

  it('bypasses a fresh cached value when force: true is passed', async () => {
    const cache = new TtlCache<string>(10_000);
    cache.set('k', 'old');

    const loader = vi.fn(async () => 'new');
    expect(await cache.getOrLoad('k', loader)).toBe('old');
    expect(loader).not.toHaveBeenCalled();

    expect(await cache.getOrLoad('k', loader, { force: true })).toBe('new');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.getFresh('k')).toBe('new');
  });

  it('recovers cleanly after a rejected loader so subsequent calls succeed', async () => {
    const cache = new TtlCache<string>(10_000);
    const failing = vi.fn(async () => {
      throw new Error('network blip');
    });
    const succeeding = vi.fn(async () => 'recovered');

    await expect(cache.getOrLoad('k', failing)).rejects.toThrow('network blip');
    expect(cache.getFresh('k')).toBeUndefined();

    await expect(cache.getOrLoad('k', succeeding)).resolves.toBe('recovered');
    expect(succeeding).toHaveBeenCalledTimes(1);
    expect(cache.getFresh('k')).toBe('recovered');
  });
});
