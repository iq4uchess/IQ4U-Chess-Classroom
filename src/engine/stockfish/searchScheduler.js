const DEFAULT_MAX_CONCURRENT = 4;

const now = () => Date.now();

class SearchSlot {
  constructor() {
    this.active = false;
    this.boardIndex = null;
    this.side = null;
    this.startedAt = null;
  }
}

export class SearchScheduler {
  constructor({ maxConcurrent = DEFAULT_MAX_CONCURRENT } = {}) {
    this.maxConcurrent = Math.max(1, Math.min(16, Number(maxConcurrent) || DEFAULT_MAX_CONCURRENT));
    this.slots = Array.from({ length: this.maxConcurrent }, () => new SearchSlot());
    this.queue = [];
    this.activeCount = 0;
    this.totalScheduled = 0;
    this.totalCompleted = 0;
    this.totalWaitMs = 0;
  }

  /**
   * Schedule a search through the bounded scheduler.
   * `runFn` is an async function that performs the actual Stockfish search.
   * `priority` (higher = more important) and `boardIndex`/`side` are used for
   * ordering and observability. Returns a promise that resolves with the
   * search result.
   */
  schedule(runFn, { boardIndex, side, priority = 0 } = {}) {
    const entry = {
      id: ++this.totalScheduled,
      boardIndex,
      side,
      priority,
      runFn,
      enqueuedAt: now(),
      resolve: null,
      reject: null
    };
    const promise = new Promise((resolve, reject) => {
      entry.resolve = resolve;
      entry.reject = reject;
    });
    this.queue.push(entry);
    this._drain();
    return promise;
  }

  _drain() {
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      // Sort by priority (descending), then enqueue order (ascending) for fairness.
      this.queue.sort((a, b) => b.priority - a.priority || a.id - b.id);
      const entry = this.queue.shift();
      const slotIndex = this.slots.findIndex((s) => !s.active);
      if (slotIndex < 0) break;
      const slot = this.slots[slotIndex];
      slot.active = true;
      slot.boardIndex = entry.boardIndex;
      slot.side = entry.side;
      slot.startedAt = now();
      this.activeCount += 1;
      const waitMs = slot.startedAt - entry.enqueuedAt;
      this.totalWaitMs += waitMs;

      entry
        .runFn()
        .then((result) => {
          entry.resolve(result);
          this._releaseSlot(slotIndex);
        })
        .catch((err) => {
          entry.reject(err);
          this._releaseSlot(slotIndex);
        });
    }
  }

  _releaseSlot(slotIndex) {
    const slot = this.slots[slotIndex];
    slot.active = false;
    slot.boardIndex = null;
    slot.side = null;
    slot.startedAt = null;
    this.activeCount -= 1;
    this.totalCompleted += 1;
    this._drain();
  }

  get stats() {
    return {
      maxConcurrent: this.maxConcurrent,
      activeCount: this.activeCount,
      queuedCount: this.queue.length,
      totalScheduled: this.totalScheduled,
      totalCompleted: this.totalCompleted,
      averageWaitMs: this.totalCompleted > 0 ? Math.round(this.totalWaitMs / this.totalCompleted) : 0
    };
  }

  get isIdle() {
    return this.activeCount === 0 && this.queue.length === 0;
  }
}

export const defaultScheduler = new SearchScheduler();
