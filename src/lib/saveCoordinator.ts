import type { ProseMirrorDoc } from '../types/database';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error' | 'readonly';

export interface SavePayload {
  title: string;
  content: ProseMirrorDoc;
}

export type SaveResult =
  | { status: 'ok'; version: number; updatedAt: string }
  | { status: 'conflict'; latestVersion: number | null }
  | { status: 'access_lost' }
  | { status: 'error'; message: string };

export interface SaveSnapshot {
  status: SaveStatus;
  version: number;
  lastSavedAt: string | null;
  errorMessage: string | null;
  latestConflictVersion: number | null;
  isDirty: boolean;
  hasAccessLost: boolean;
}

export interface SaveCoordinatorOptions {
  initialVersion: number;
  initialUpdatedAt: string | null;
  initialPayload: SavePayload;
  readonly: boolean;
  debounceMs?: number;
  saveFn: (request: SavePayload & { expectedVersion: number }) => Promise<SaveResult>;
  onStateChange: (snapshot: SaveSnapshot) => void;
}

/**
 * Single-flight debounced autosave engine with optimistic locking.
 *
 * Guarantees:
 * - At most one `saveFn` request is in flight at any time (so rapid edits
 *   cannot conflict with the same user's own previous save).
 * - Edits arriving while a save is in flight are coalesced into exactly one
 *   follow-up save using the updated version returned by the server.
 * - Conflicts and lost access immediately pause autosave while keeping the
 *   user's latest draft available for copying or exporting.
 */
export class SaveCoordinator {
  private readonly saveFn: SaveCoordinatorOptions['saveFn'];
  private readonly onStateChange: SaveCoordinatorOptions['onStateChange'];
  private readonly debounceMs: number;

  private readonlyMode: boolean;
  private version: number;
  private lastSavedAt: string | null;
  private status: SaveStatus;
  private errorMessage: string | null = null;
  private latestConflictVersion: number | null = null;
  private hasAccessLost = false;

  private latestDraft: SavePayload;
  private lastSavedKey: string;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightPromise: Promise<void> | null = null;
  private queuedWhileSaving = false;
  private disposed = false;

  constructor(options: SaveCoordinatorOptions) {
    this.saveFn = options.saveFn;
    this.onStateChange = options.onStateChange;
    this.debounceMs = options.debounceMs ?? 1200;
    this.readonlyMode = options.readonly;
    this.version = options.initialVersion;
    this.lastSavedAt = options.initialUpdatedAt;
    this.status = options.readonly ? 'readonly' : 'saved';
    this.latestDraft = {
      title: options.initialPayload.title,
      content: options.initialPayload.content,
    };
    this.lastSavedKey = serializePayload(this.latestDraft);
    this.emit();
  }

  getSnapshot(): SaveSnapshot {
    return {
      status: this.status,
      version: this.version,
      lastSavedAt: this.lastSavedAt,
      errorMessage: this.errorMessage,
      latestConflictVersion: this.latestConflictVersion,
      isDirty: serializePayload(this.latestDraft) !== this.lastSavedKey,
      hasAccessLost: this.hasAccessLost,
    };
  }

  getLatestDraft(): SavePayload {
    return this.latestDraft;
  }

  setReadonly(readonly: boolean): void {
    this.readonlyMode = readonly;
    if (readonly) {
      this.clearTimer();
      this.status = 'readonly';
      this.errorMessage = null;
    } else if (this.status === 'readonly') {
      this.status = this.isDraftDirty() ? 'dirty' : 'saved';
    }
    this.emit();
  }

  schedule(payload: SavePayload): void {
    if (this.disposed || this.readonlyMode) return;

    this.latestDraft = { title: payload.title, content: payload.content };

    // When conflicted or access is lost, keep storing latest local draft for copy/export
    // without overwriting server state automatically.
    if (this.status === 'conflict' || this.hasAccessLost) {
      this.emit();
      return;
    }

    if (!this.isDraftDirty()) {
      this.clearTimer();
      if (!this.inFlightPromise) {
        this.status = 'saved';
        this.errorMessage = null;
        this.emit();
      }
      return;
    }

    this.errorMessage = null;

    if (this.inFlightPromise) {
      this.queuedWhileSaving = true;
      this.status = 'saving';
      this.emit();
      return;
    }

    this.status = 'dirty';
    this.emit();

    this.clearTimer();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.runSaveLoop();
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    if (this.disposed || this.readonlyMode || this.status === 'conflict' || this.hasAccessLost) {
      return;
    }

    this.clearTimer();

    if (this.inFlightPromise) {
      if (this.isDraftDirty()) {
        this.queuedWhileSaving = true;
      }
      await this.inFlightPromise;
      return;
    }

    if (!this.isDraftDirty() && this.status !== 'error') {
      return;
    }

    await this.runSaveLoop();
  }

  resetFromServer(version: number, updatedAt: string, payload: SavePayload): void {
    this.clearTimer();
    this.queuedWhileSaving = false;
    this.version = version;
    this.lastSavedAt = updatedAt;
    this.latestDraft = { title: payload.title, content: payload.content };
    this.lastSavedKey = serializePayload(this.latestDraft);
    this.errorMessage = null;
    this.latestConflictVersion = null;
    this.hasAccessLost = false;
    this.status = this.readonlyMode ? 'readonly' : 'saved';
    this.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private isDraftDirty(): boolean {
    return serializePayload(this.latestDraft) !== this.lastSavedKey;
  }

  private clearTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private async runSaveLoop(): Promise<void> {
    if (this.inFlightPromise || this.disposed || this.readonlyMode) return;

    const promise = (async () => {
      do {
        this.queuedWhileSaving = false;

        if (this.disposed || this.readonlyMode || this.status === 'conflict' || this.hasAccessLost) {
          break;
        }

        const snapshotPayload = {
          title: this.latestDraft.title.trim() || 'Untitled Document',
          content: this.latestDraft.content,
        };
        const snapshotKey = serializePayload(snapshotPayload);
        const expectedVersion = this.version;

        this.status = 'saving';
        this.errorMessage = null;
        this.emit();

        let result: SaveResult;
        try {
          result = await this.saveFn({
            title: snapshotPayload.title,
            content: snapshotPayload.content,
            expectedVersion,
          });
        } catch (err) {
          result = {
            status: 'error',
            message: err instanceof Error ? err.message : 'Network error while saving.',
          };
        }

        if (this.disposed) break;

        if (result.status === 'ok') {
          this.version = result.version;
          this.lastSavedAt = result.updatedAt;
          this.lastSavedKey = snapshotKey;
          this.errorMessage = null;

          if (this.readonlyMode) {
            this.queuedWhileSaving = false;
            this.status = 'readonly';
          } else if (this.queuedWhileSaving || this.isDraftDirty()) {
            // If new edits arrived while the request was in flight, loop once more.
            this.queuedWhileSaving = true;
            this.status = 'saving';
          } else {
            this.status = 'saved';
          }
          this.emit();
        } else if (result.status === 'conflict') {
          this.queuedWhileSaving = false;
          this.latestConflictVersion = result.latestVersion;
          this.status = 'conflict';
          this.errorMessage =
            'This document was updated in another session. Reload the latest version or copy your draft before reloading.';
          this.emit();
          break;
        } else if (result.status === 'access_lost') {
          this.queuedWhileSaving = false;
          this.hasAccessLost = true;
          this.status = 'conflict';
          this.errorMessage =
            'You no longer have access to save this document (it may have been deleted or your permissions changed).';
          this.emit();
          break;
        } else {
          this.queuedWhileSaving = false;
          this.status = 'error';
          this.errorMessage = result.message;
          this.emit();
          break;
        }
      } while (this.queuedWhileSaving);
    })();

    this.inFlightPromise = promise;
    try {
      await promise;
    } finally {
      this.inFlightPromise = null;
    }
  }

  private emit(): void {
    if (this.disposed) return;
    this.onStateChange(this.getSnapshot());
  }
}

function serializePayload(payload: SavePayload): string {
  return JSON.stringify({
    title: payload.title.trim() || 'Untitled Document',
    content: payload.content,
  });
}
