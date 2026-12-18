import type Map from 'ol/Map';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import type Interaction from 'ol/interaction/Interaction';

export type LeaseTarget = 'dragPan' | 'doubleClickZoom';

export interface LeaseReleaseOptions {
  defer?: boolean;
}

export interface MapInteractionLease {
  acquire(owner: symbol, targets: LeaseTarget | LeaseTarget[]): void;
  release(owner: symbol, targets?: LeaseTarget | LeaseTarget[], options?: LeaseReleaseOptions): void;
  releaseAll(owner: symbol, options?: LeaseReleaseOptions): void;
  setCursor(owner: symbol, cursor: string | null): void;
}

interface InteractionSnapshot {
  restoreTo: boolean;
  active: boolean;
  onActive?: () => void;
  ownSetActiveDesc?: PropertyDescriptor;
  origSetActive?: Interaction['setActive'];
  wrappedSetActive?: Interaction['setActive'];
}

interface LeaseTargetState {
  owners: Set<symbol>;
  snapshots: globalThis.Map<Interaction, InteractionSnapshot>;
  pendingRestore?: ReturnType<typeof setTimeout>;
  trackedCollection?: any;
  onCollectionAdd?: (event: { element?: unknown }) => void;
  onCollectionRemove?: (event: { element?: unknown }) => void;
  mutating: boolean;
}

interface CursorState {
  original: string;
  lastWritten?: string;
  entries: globalThis.Map<symbol, string>;
}

const LEASE_REGISTRY_KEY = Symbol.for('ol-plot.interaction-lease.v1');
const ALL_TARGETS: LeaseTarget[] = ['dragPan', 'doubleClickZoom'];

function normalizeTargets(targets?: LeaseTarget | LeaseTarget[]): LeaseTarget[] {
  if (targets === undefined) return ALL_TARGETS;
  return Array.isArray(targets) ? targets : [targets];
}

function matchesTarget(target: LeaseTarget, interaction: unknown): interaction is Interaction {
  return target === 'dragPan' ? interaction instanceof DragPan : interaction instanceof DoubleClickZoom;
}

function getLastCursor(entries: globalThis.Map<symbol, string>): string | undefined {
  let last: string | undefined;
  entries.forEach((value) => {
    last = value;
  });
  return last;
}

function createTargetState(): LeaseTargetState {
  return {
    owners: new Set<symbol>(),
    snapshots: new globalThis.Map<Interaction, InteractionSnapshot>(),
    mutating: false,
  };
}

function createMapInteractionLease(map: Map): MapInteractionLease {
  const targetsState: Record<LeaseTarget, LeaseTargetState> = {
    dragPan: createTargetState(),
    doubleClickZoom: createTargetState(),
  };

  const cursorState: CursorState = {
    original: '',
    entries: new globalThis.Map<symbol, string>(),
  };

  const isTargetHeld = (state: LeaseTargetState): boolean =>
    state.owners.size > 0 || state.pendingRestore !== undefined;

  const setActiveSilently = (state: LeaseTargetState, interaction: Interaction, active: boolean) => {
    const snapshot = state.snapshots.get(interaction);
    const fn = snapshot?.origSetActive ?? interaction.setActive;
    state.mutating = true;
    try {
      fn.call(interaction, active);
    } finally {
      state.mutating = false;
    }
  };

  const trackInteraction = (state: LeaseTargetState, interaction: Interaction) => {
    if (state.snapshots.has(interaction)) return;
    const snapshot: InteractionSnapshot = {
      restoreTo: interaction.getActive(),
      active: true,
    };
    const origSetActive = interaction.setActive;
    const ownDesc = Object.getOwnPropertyDescriptor(interaction, 'setActive');
    if (
      typeof origSetActive === 'function' &&
      Object.isExtensible(interaction) &&
      (!ownDesc || (ownDesc.configurable && ownDesc.writable))
    ) {
      // OL BaseObject.set() skips 'change:active' when active is already false,
      // so intercept public setActive() during the lease to capture host setActive(false).
      const wrappedSetActive: Interaction['setActive'] = function leasedSetActive(nextActive: boolean) {
        if (!snapshot.active) {
          return origSetActive.call(this, nextActive);
        }
        if (!state.mutating) {
          snapshot.restoreTo = !!nextActive;
          if (nextActive && isTargetHeld(state)) {
            return;
          }
        }
        return origSetActive.call(this, nextActive);
      };
      snapshot.ownSetActiveDesc = ownDesc;
      snapshot.origSetActive = origSetActive;
      snapshot.wrappedSetActive = wrappedSetActive;
      Object.defineProperty(interaction, 'setActive', {
        value: wrappedSetActive,
        configurable: true,
        writable: true,
        enumerable: ownDesc ? ownDesc.enumerable : false,
      });
    }
    if (typeof (interaction as any).on === 'function') {
      const onActive = () => {
        if (state.mutating) return;
        const nextActive = interaction.getActive();
        snapshot.restoreTo = nextActive;
        if (nextActive && isTargetHeld(state)) {
          setActiveSilently(state, interaction, false);
        }
      };
      snapshot.onActive = onActive;
      (interaction as any).on('change:active', onActive);
    }
    state.snapshots.set(interaction, snapshot);
    setActiveSilently(state, interaction, false);
  };

  const untrackInteraction = (state: LeaseTargetState, interaction: Interaction, restore = true) => {
    const snapshot = state.snapshots.get(interaction);
    if (!snapshot) return;
    snapshot.active = false;
    state.snapshots.delete(interaction);
    if (snapshot.wrappedSetActive && interaction.setActive === snapshot.wrappedSetActive) {
      if (snapshot.ownSetActiveDesc) {
        Object.defineProperty(interaction, 'setActive', snapshot.ownSetActiveDesc);
      } else {
        delete (interaction as any).setActive;
      }
    }
    if (snapshot.onActive && typeof (interaction as any).un === 'function') {
      (interaction as any).un('change:active', snapshot.onActive);
    }
    if (restore) {
      const fn = snapshot.origSetActive ?? interaction.setActive;
      state.mutating = true;
      try {
        fn.call(interaction, snapshot.restoreTo);
      } finally {
        state.mutating = false;
      }
    }
  };

  const attachCollectionListeners = (target: LeaseTarget, state: LeaseTargetState) => {
    if (state.onCollectionAdd) return;
    const collection = map.getInteractions?.();
    if (!collection || typeof (collection as any).on !== 'function') return;
    const onAdd = (event: { element?: unknown }) => {
      if (event?.element && matchesTarget(target, event.element)) {
        trackInteraction(state, event.element);
      }
    };
    const onRemove = (event: { element?: unknown }) => {
      if (event?.element && state.snapshots.has(event.element as Interaction)) {
        untrackInteraction(state, event.element as Interaction, true);
      }
    };
    state.trackedCollection = collection;
    state.onCollectionAdd = onAdd;
    state.onCollectionRemove = onRemove;
    (collection as any).on('add', onAdd);
    (collection as any).on('remove', onRemove);
  };

  const detachCollectionListeners = (state: LeaseTargetState) => {
    const collection = state.trackedCollection;
    if (collection && typeof collection.un === 'function') {
      if (state.onCollectionAdd) collection.un('add', state.onCollectionAdd);
      if (state.onCollectionRemove) collection.un('remove', state.onCollectionRemove);
    }
    state.trackedCollection = undefined;
    state.onCollectionAdd = undefined;
    state.onCollectionRemove = undefined;
  };

  const restoreTarget = (state: LeaseTargetState) => {
    if (state.pendingRestore !== undefined) {
      clearTimeout(state.pendingRestore);
      state.pendingRestore = undefined;
    }
    detachCollectionListeners(state);
    const tracked = Array.from(state.snapshots.keys());
    tracked.forEach((interaction) => {
      untrackInteraction(state, interaction, true);
    });
  };

  const scanInteractions = (target: LeaseTarget, state: LeaseTargetState) => {
    const interactions = map.getInteractions?.()?.getArray?.();
    if (!Array.isArray(interactions)) return;
    interactions.forEach((item) => {
      if (!matchesTarget(target, item)) return;
      if (!state.snapshots.has(item)) {
        trackInteraction(state, item);
      } else if (item.getActive()) {
        setActiveSilently(state, item, false);
      }
    });
  };

  const acquire = (owner: symbol, targets: LeaseTarget | LeaseTarget[]) => {
    normalizeTargets(targets).forEach((target) => {
      const state = targetsState[target];
      if (state.pendingRestore !== undefined) {
        clearTimeout(state.pendingRestore);
        state.pendingRestore = undefined;
        state.owners.add(owner);
        attachCollectionListeners(target, state);
        scanInteractions(target, state);
        return;
      }
      const wasEmpty = state.owners.size === 0;
      state.owners.add(owner);
      if (wasEmpty) {
        attachCollectionListeners(target, state);
      }
      scanInteractions(target, state);
    });
  };

  const release = (owner: symbol, targets?: LeaseTarget | LeaseTarget[], options?: LeaseReleaseOptions) => {
    normalizeTargets(targets).forEach((target) => {
      const state = targetsState[target];
      if (!state.owners.has(owner)) return;
      state.owners.delete(owner);
      if (state.owners.size > 0) return;

      if (options?.defer) {
        if (state.pendingRestore !== undefined) {
          clearTimeout(state.pendingRestore);
        }
        state.pendingRestore = setTimeout(() => {
          state.pendingRestore = undefined;
          if (state.owners.size === 0) {
            restoreTarget(state);
          }
        }, 0);
      } else {
        restoreTarget(state);
      }
    });
  };

  const setCursor = (owner: symbol, cursor: string | null) => {
    const target = map.getTargetElement?.();
    const style = target?.style;

    if (cursor === null) {
      if (!cursorState.entries.has(owner)) return;
      const hadWritten = cursorState.lastWritten;
      cursorState.entries.delete(owner);
      const next = getLastCursor(cursorState.entries);
      if (next !== undefined) {
        if (style) {
          if (hadWritten !== undefined && style.cursor !== hadWritten) {
            cursorState.original = style.cursor;
          }
          style.cursor = next;
          cursorState.lastWritten = next;
        }
      } else {
        if (style && hadWritten !== undefined && style.cursor === hadWritten) {
          style.cursor = cursorState.original;
        }
        cursorState.lastWritten = undefined;
      }
      return;
    }

    const wasEmpty = cursorState.entries.size === 0;
    const prevTop = getLastCursor(cursorState.entries);

    if ((wasEmpty || cursorState.lastWritten === undefined) && style) {
      cursorState.original = style.cursor;
    }
    cursorState.entries.set(owner, cursor);
    const next = getLastCursor(cursorState.entries)!;

    if (!style) return;

    if (!wasEmpty && next === prevTop && cursorState.lastWritten !== undefined) {
      return;
    }

    if (!wasEmpty && cursorState.lastWritten !== undefined && style.cursor !== cursorState.lastWritten) {
      cursorState.original = style.cursor;
    }
    style.cursor = next;
    cursorState.lastWritten = next;
  };

  const releaseAll = (owner: symbol, options?: LeaseReleaseOptions) => {
    release(owner, ALL_TARGETS, options);
    setCursor(owner, null);
  };

  return {
    acquire,
    release,
    releaseAll,
    setCursor,
  };
}

export function getInteractionLease(map: Map): MapInteractionLease {
  const existing = (map as any)[LEASE_REGISTRY_KEY] as MapInteractionLease | undefined;
  if (existing) return existing;
  const lease = createMapInteractionLease(map);
  Object.defineProperty(map, LEASE_REGISTRY_KEY, {
    value: lease,
    configurable: true,
    enumerable: false,
    writable: false,
  });
  return lease;
}
