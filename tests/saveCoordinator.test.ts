import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveCoordinator, type SaveResult, type SaveSnapshot } from '../src/lib/saveCoordinator';
import type { ProseMirrorDoc } from '../src/types/database';

function docWithText(text: string): ProseMirrorDoc {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

describe('SaveCoordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces rapid edits and enforces single-flight coalescing with incremented versions', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const calls: Array<{ title: string; text: string; expectedVersion: number }> = [];
    const resolvers: Array<(res: SaveResult) => void> = [];
    const snapshots: SaveSnapshot[] = [];

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Draft', content: docWithText('v1') },
      readonly: false,
      debounceMs: 800,
      saveFn: (req) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        calls.push({
          title: req.title,
          text: req.content.content?.[0]?.content?.[0]?.text ?? '',
          expectedVersion: req.expectedVersion,
        });
        return new Promise<SaveResult>((resolve) => {
          resolvers.push((res) => {
            inFlight -= 1;
            resolve(res);
          });
        });
      },
      onStateChange: (snap) => snapshots.push(snap),
    });

    coordinator.schedule({ title: 'Draft', content: docWithText('a') });
    coordinator.schedule({ title: 'Draft', content: docWithText('ab') });
    await vi.advanceTimersByTimeAsync(799);
    expect(calls).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ title: 'Draft', text: 'ab', expectedVersion: 1 });

    // Edit repeatedly while request #1 is still in flight
    coordinator.schedule({ title: 'Draft', content: docWithText('abc') });
    coordinator.schedule({ title: 'Draft 2', content: docWithText('abcd') });
    await vi.advanceTimersByTimeAsync(2000);

    // Must never fire a second concurrent request!
    expect(calls).toHaveLength(1);
    expect(maxInFlight).toBe(1);

    // Resolve request #1 -> coordinator immediately sends ONE coalesced follow-up using version 2
    resolvers[0]({ status: 'ok', version: 2, updatedAt: '2026-12-29T00:00:02Z' });
    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({ title: 'Draft 2', text: 'abcd', expectedVersion: 2 });
    expect(maxInFlight).toBe(1);

    resolvers[1]({ status: 'ok', version: 3, updatedAt: '2026-12-29T00:00:04Z' });
    await vi.runAllTimersAsync();

    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().version).toBe(3);
    expect(coordinator.getSnapshot().isDirty).toBe(false);
    expect(snapshots.some((s) => s.status === 'saving')).toBe(true);
    coordinator.dispose();
  });

  it('pauses autosave and preserves local draft on optimistic-locking conflict', async () => {
    const saveFn = vi.fn(async (): Promise<SaveResult> => ({
      status: 'conflict',
      latestVersion: 5,
    }));

    const coordinator = new SaveCoordinator({
      initialVersion: 2,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Roadmap', content: docWithText('initial') },
      readonly: false,
      debounceMs: 500,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Roadmap', content: docWithText('my local edit') });
    await vi.advanceTimersByTimeAsync(500);

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(coordinator.getSnapshot().status).toBe('conflict');
    expect(coordinator.getSnapshot().latestConflictVersion).toBe(5);
    expect(coordinator.getLatestDraft().content).toEqual(docWithText('my local edit'));

    // Further edits keep updating local draft without auto-overwriting server
    coordinator.schedule({ title: 'Roadmap', content: docWithText('more local edits') });
    await vi.advanceTimersByTimeAsync(5000);
    await coordinator.flush();
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(coordinator.getLatestDraft().content).toEqual(docWithText('more local edits'));

    // Reloading latest clears conflict and accepts new base version
    coordinator.resetFromServer(5, '2026-12-29T00:05:00Z', {
      title: 'Roadmap',
      content: docWithText('server latest'),
    });
    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().version).toBe(5);
    coordinator.dispose();
  });

  it('transitions to error on failure and retries cleanly on flush', async () => {
    let attempt = 0;
    const saveFn = vi.fn(async (): Promise<SaveResult> => {
      attempt += 1;
      if (attempt === 1) return { status: 'error', message: 'Temporary network failure' };
      return { status: 'ok', version: 2, updatedAt: '2026-12-29T00:01:00Z' };
    });

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Note', content: docWithText('start') },
      readonly: false,
      debounceMs: 200,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Note', content: docWithText('updated') });
    await vi.advanceTimersByTimeAsync(200);
    expect(coordinator.getSnapshot().status).toBe('error');
    expect(coordinator.getSnapshot().errorMessage).toContain('Temporary network failure');

    await coordinator.flush();
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().version).toBe(2);
    coordinator.dispose();
  });

  it('never issues save requests in readonly mode', async () => {
    const saveFn = vi.fn(async (): Promise<SaveResult> => ({
      status: 'ok',
      version: 2,
      updatedAt: '2026-12-29T00:01:00Z',
    }));

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Shared View', content: docWithText('read only') },
      readonly: true,
      debounceMs: 100,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Shared View', content: docWithText('hacked') });
    await vi.advanceTimersByTimeAsync(1000);
    await coordinator.flush();

    expect(saveFn).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot().status).toBe('readonly');
    coordinator.dispose();
  });

  it('stays readonly if setReadonly(true) is called while a save is in flight', async () => {
    let resolveSave!: (res: SaveResult) => void;
    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Shared', content: docWithText('v1') },
      readonly: false,
      debounceMs: 100,
      saveFn: () =>
        new Promise<SaveResult>((resolve) => {
          resolveSave = resolve;
        }),
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Shared', content: docWithText('v2') });
    await vi.advanceTimersByTimeAsync(100);
    expect(coordinator.getSnapshot().status).toBe('saving');

    coordinator.setReadonly(true);
    resolveSave({ status: 'ok', version: 2, updatedAt: '2026-12-29T00:00:05Z' });
    await Promise.resolve();
    await Promise.resolve();

    expect(coordinator.getSnapshot().status).toBe('readonly');
    expect(coordinator.getSnapshot().version).toBe(2);
    coordinator.dispose();
  });

  it('pauses autosave and marks hasAccessLost on access_lost while preserving draft', async () => {
    const saveFn = vi.fn(async (): Promise<SaveResult> => ({
      status: 'access_lost',
    }));

    const coordinator = new SaveCoordinator({
      initialVersion: 3,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Shared Doc', content: docWithText('initial') },
      readonly: false,
      debounceMs: 200,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Shared Doc', content: docWithText('unsaved local draft') });
    await vi.advanceTimersByTimeAsync(200);

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(coordinator.getSnapshot().status).toBe('conflict');
    expect(coordinator.getSnapshot().hasAccessLost).toBe(true);
    expect(coordinator.getSnapshot().errorMessage).toContain('no longer have access');
    expect(coordinator.getLatestDraft().content).toEqual(docWithText('unsaved local draft'));

    coordinator.schedule({ title: 'Shared Doc', content: docWithText('after revoke') });
    await vi.advanceTimersByTimeAsync(2000);
    await coordinator.flush();
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(coordinator.getLatestDraft().content).toEqual(docWithText('after revoke'));
    coordinator.dispose();
  });

  it('catches a thrown saveFn rejection and transitions to error', async () => {
    const saveFn = vi
      .fn<() => Promise<SaveResult>>()
      .mockRejectedValueOnce(new Error('Connection dropped'))
      .mockResolvedValueOnce({ status: 'ok', version: 2, updatedAt: '2026-12-29T00:02:00Z' });

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Doc', content: docWithText('v1') },
      readonly: false,
      debounceMs: 200,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Doc', content: docWithText('v2') });
    await vi.advanceTimersByTimeAsync(200);

    expect(coordinator.getSnapshot().status).toBe('error');
    expect(coordinator.getSnapshot().errorMessage).toBe('Connection dropped');
    expect(coordinator.getSnapshot().isDirty).toBe(true);

    await coordinator.flush();
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().version).toBe(2);
    coordinator.dispose();
  });

  it('coalesces flush() called during an in-flight save without exceeding single-flight', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const calls: number[] = [];
    const resolvers: Array<(res: SaveResult) => void> = [];

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Doc', content: docWithText('v1') },
      readonly: false,
      debounceMs: 200,
      saveFn: (req) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        calls.push(req.expectedVersion);
        return new Promise<SaveResult>((resolve) => {
          resolvers.push((res) => {
            inFlight -= 1;
            resolve(res);
          });
        });
      },
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Doc', content: docWithText('v2') });
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toEqual([1]);

    // Queue another edit while save #1 is still in flight, then flush()
    coordinator.schedule({ title: 'Doc', content: docWithText('v3') });
    const flushPromise = coordinator.flush();
    expect(calls).toEqual([1]);
    expect(maxInFlight).toBe(1);

    resolvers[0]({ status: 'ok', version: 2, updatedAt: '2026-12-29T00:00:02Z' });
    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toEqual([1, 2]);
    expect(maxInFlight).toBe(1);

    resolvers[1]({ status: 'ok', version: 3, updatedAt: '2026-12-29T00:00:04Z' });
    await flushPromise;

    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().version).toBe(3);
    expect(coordinator.getSnapshot().isDirty).toBe(false);
    coordinator.dispose();
  });

  it('clears dirty status and cancels pending autosave when reverted to clean state', async () => {
    const saveFn = vi.fn(async (): Promise<SaveResult> => ({
      status: 'ok',
      version: 2,
      updatedAt: '2026-12-29T00:01:00Z',
    }));

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Note', content: docWithText('original') },
      readonly: false,
      debounceMs: 500,
      saveFn,
      onStateChange: () => {},
    });

    coordinator.schedule({ title: 'Note', content: docWithText('changed') });
    expect(coordinator.getSnapshot().status).toBe('dirty');
    expect(coordinator.getSnapshot().isDirty).toBe(true);

    coordinator.schedule({ title: 'Note', content: docWithText('original') });
    expect(coordinator.getSnapshot().status).toBe('saved');
    expect(coordinator.getSnapshot().isDirty).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(saveFn).not.toHaveBeenCalled();
    coordinator.dispose();
  });

  it('suppresses pending timers and callbacks after dispose()', async () => {
    const saveFn = vi.fn(async (): Promise<SaveResult> => ({
      status: 'ok',
      version: 2,
      updatedAt: '2026-12-29T00:01:00Z',
    }));
    const onStateChange = vi.fn();

    const coordinator = new SaveCoordinator({
      initialVersion: 1,
      initialUpdatedAt: '2026-12-29T00:00:00Z',
      initialPayload: { title: 'Note', content: docWithText('start') },
      readonly: false,
      debounceMs: 300,
      saveFn,
      onStateChange,
    });

    coordinator.schedule({ title: 'Note', content: docWithText('pending') });
    const callsBeforeDispose = onStateChange.mock.calls.length;

    coordinator.dispose();
    coordinator.schedule({ title: 'Note', content: docWithText('after dispose') });
    await vi.advanceTimersByTimeAsync(2000);
    await coordinator.flush();

    expect(saveFn).not.toHaveBeenCalled();
    expect(onStateChange).toHaveBeenCalledTimes(callsBeforeDispose);
  });
});
