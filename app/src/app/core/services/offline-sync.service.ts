import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type SyncActionItem =
  | {
      id: string;
      kind: 'dose_action';
      personId: string;
      doseId: string;
      action: 'taken' | 'snooze' | 'skip';
      snoozeMinutes: number;
      label: string;
      queuedAt: string;
    }
  | {
      id: string;
      kind: 'log_vital';
      personId: string;
      payload: {
        systolic?: number | null;
        diastolic?: number | null;
        blood_sugar_mg_dl?: number | null;
        sugar_context?: string | null;
        weight_kg?: number | null;
        note?: string | null;
      };
      label: string;
      queuedAt: string;
    };

export interface SyncConflictItem {
  id: string;
  item: SyncActionItem;
  reason: string;
  detectedAt: string;
}

export interface SyncStatusSnapshot {
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  pending: SyncActionItem[];
  conflicts: SyncConflictItem[];
}

const QUEUE_KEY = 'pillpal_sync_queue_v1';
const CONFLICTS_KEY = 'pillpal_sync_conflicts_v1';
const LAST_SYNC_KEY = 'pillpal_last_sync_at_v1';

/**
 * Offline-first FIFO mutation queue & server conflict tracker.
 * Queues dose confirmation & vitals writes when offline or on transient 5xx/network loss,
 * then flushes automatically when connectivity returns.
 */
@Injectable({ providedIn: 'root' })
export class OfflineSyncService {
  private readonly _status$ = new BehaviorSubject<SyncStatusSnapshot>(this.buildSnapshot(false));
  readonly status$ = this._status$.asObservable();

  constructor(private readonly zone: NgZone) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.zone.run(() => this.emitSnapshot(this._status$.value.syncing));
      });
      window.addEventListener('offline', () => {
        this.zone.run(() => this.emitSnapshot(this._status$.value.syncing));
      });
    }
  }

  get isOnline(): boolean {
    return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  }

  getSnapshot(): SyncStatusSnapshot {
    return this._status$.value;
  }

  isNetworkOrOutage(err: unknown): boolean {
    if (!this.isOnline) return true;
    const status = (err as { status?: number })?.status;
    return status === undefined || status === 0 || status === 408 || status === 429 || status >= 500;
  }

  isConflictError(err: unknown): boolean {
    const status = (err as { status?: number })?.status;
    return status === 404 || status === 409;
  }

  enqueueDoseAction(
    personId: string,
    doseId: string,
    action: 'taken' | 'snooze' | 'skip',
    snoozeMinutes: number,
    label: string,
  ): SyncActionItem {
    const queue = this.readQueue().filter((x) => !(x.kind === 'dose_action' && x.doseId === doseId));
    const entry: SyncActionItem = {
      id: this.uid(),
      kind: 'dose_action',
      personId,
      doseId,
      action,
      snoozeMinutes,
      label,
      queuedAt: new Date().toISOString(),
    };
    queue.push(entry);
    this.writeQueue(queue);
    this.emitSnapshot(false);
    return entry;
  }

  enqueueVital(
    personId: string,
    payload: {
      systolic?: number | null;
      diastolic?: number | null;
      blood_sugar_mg_dl?: number | null;
      sugar_context?: string | null;
      weight_kg?: number | null;
      note?: string | null;
    },
    label: string,
  ): SyncActionItem {
    const queue = this.readQueue();
    const entry: SyncActionItem = {
      id: this.uid(),
      kind: 'log_vital',
      personId,
      payload,
      label,
      queuedAt: new Date().toISOString(),
    };
    queue.push(entry);
    this.writeQueue(queue);
    this.emitSnapshot(false);
    return entry;
  }

  readQueue(): SyncActionItem[] {
    return this.readJson<SyncActionItem[]>(QUEUE_KEY, []);
  }

  removeFromQueue(id: string): void {
    this.writeQueue(this.readQueue().filter((x) => x.id !== id));
    this.emitSnapshot(this._status$.value.syncing);
  }

  recordConflict(item: SyncActionItem, reason: string): void {
    this.writeQueue(this.readQueue().filter((x) => x.id !== item.id));
    const conflicts = this.readJson<SyncConflictItem[]>(CONFLICTS_KEY, []);
    conflicts.unshift({
      id: item.id,
      item,
      reason,
      detectedAt: new Date().toISOString(),
    });
    this.writeJson(CONFLICTS_KEY, conflicts.slice(0, 20));
    this.emitSnapshot(this._status$.value.syncing);
  }

  discardConflict(conflictId: string): void {
    const conflicts = this.readJson<SyncConflictItem[]>(CONFLICTS_KEY, []).filter((c) => c.id !== conflictId);
    this.writeJson(CONFLICTS_KEY, conflicts);
    this.emitSnapshot(this._status$.value.syncing);
  }

  requeueConflict(conflictId: string): void {
    const conflicts = this.readJson<SyncConflictItem[]>(CONFLICTS_KEY, []);
    const target = conflicts.find((c) => c.id === conflictId);
    if (!target) return;
    this.writeJson(CONFLICTS_KEY, conflicts.filter((c) => c.id !== conflictId));
    const queue = this.readQueue();
    queue.push(target.item);
    this.writeQueue(queue);
    this.emitSnapshot(false);
  }

  clearAllConflicts(): void {
    this.writeJson(CONFLICTS_KEY, []);
    this.emitSnapshot(false);
  }

  setSyncing(syncing: boolean, markSynced = false): void {
    if (markSynced) {
      try {
        localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
      } catch {
        // Ignore storage quota issues
      }
    }
    this.emitSnapshot(syncing);
  }

  private writeQueue(queue: SyncActionItem[]): void {
    this.writeJson(QUEUE_KEY, queue);
  }

  private emitSnapshot(syncing: boolean): void {
    this._status$.next(this.buildSnapshot(syncing));
  }

  private buildSnapshot(syncing: boolean): SyncStatusSnapshot {
    const pending = this.readQueue();
    const conflicts = this.readJson<SyncConflictItem[]>(CONFLICTS_KEY, []);
    let lastSyncedAt: string | null = null;
    try {
      lastSyncedAt = localStorage.getItem(LAST_SYNC_KEY);
    } catch {
      lastSyncedAt = null;
    }
    return {
      online: this.isOnline,
      syncing,
      pendingCount: pending.length,
      conflictCount: conflicts.length,
      lastSyncedAt,
      pending,
      conflicts,
    };
  }

  private readJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private writeJson(key: string, val: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage quota issues
    }
  }

  private uid(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}
