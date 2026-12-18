interface Action {
  undo: () => void;
  redo: () => void;
}

export class PlotHistory {
  private past: Action[][] = [];

  private future: Action[][] = [];

  private batch?: Action[];

  private replaying = false;

  private editing = false;

  beginEdit() {
    if (this.batch || this.replaying || !this.limit) return false;
    this.recent = undefined;
    this.batch = [];
    this.editing = true;
    return true;
  }

  commitEdit() {
    if (!this.editing || !this.batch) return false;
    const actions = this.batch;
    this.batch = undefined;
    this.editing = false;
    if (actions.length) {
      this.future = [];
      this.past.push(actions);
      if (this.past.length > this.limit) this.past.shift();
    }
    return true;
  }

  cancelEdit() {
    if (!this.editing || !this.batch) return false;
    this.beforeReplay();
    const actions = this.batch;
    this.batch = undefined;
    this.editing = false;
    this.replaying = true;
    try {
      actions.reverse().forEach((a) => a.undo());
    } finally {
      this.replaying = false;
    }
    return true;
  }

  get inEdit() {
    return this.editing;
  }

  private recent?: { key: object; action: Action; time: number };

  private limit: number;

  constructor(
    limit: number,
    private beforeReplay: () => void,
  ) {
    this.limit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  }

  get enabled() {
    return this.limit > 0 && !this.replaying;
  }

  record(action: Action, key?: object, interval = 0) {
    if (!this.limit || this.replaying) return;
    const now = Date.now();
    if (!this.batch && key && this.recent?.key === key && now - this.recent.time <= interval && interval > 0) {
      this.recent.action.redo = action.redo;
      this.recent.time = now;
      return;
    }
    this.recent = !this.batch && key && interval > 0 ? { key, action, time: now } : undefined;
    if (!this.editing) this.future = [];
    if (this.batch) this.batch.push(action);
    else this.past.push([action]);
    if (this.past.length > this.limit) this.past.shift();
  }

  transaction<T>(run: () => T) {
    if (this.batch) return run();
    const batch: Action[] = [];
    this.batch = batch;
    try {
      return run();
    } finally {
      this.batch = undefined;
      if (batch.length) this.past.push(batch);
      if (this.past.length > this.limit) this.past.shift();
    }
  }

  private replay(from: Action[][], to: Action[][], direction: 'undo' | 'redo') {
    if (this.replaying || this.batch || !from.length) return false;
    this.recent = undefined;
    this.beforeReplay();
    const batch = from.pop()!;
    this.replaying = true;
    try {
      (direction === 'undo' ? batch.slice().reverse() : batch).forEach((action) => action[direction]());
      to.push(batch);
      return true;
    } finally {
      this.replaying = false;
    }
  }

  undo() {
    return this.replay(this.past, this.future, 'undo');
  }

  redo() {
    return this.replay(this.future, this.past, 'redo');
  }

  canUndo() {
    return !this.batch && this.past.length > 0;
  }

  canRedo() {
    return !this.batch && this.future.length > 0;
  }

  clear() {
    this.batch = undefined;
    this.editing = false;
    this.recent = undefined;
    this.past = [];
    this.future = [];
  }
}
