import { useCallback, useRef, useState } from 'react';

export type HistoryScope = 'hardware' | 'host';

export interface HistoryEntryInput {
  label: string;
  scope: HistoryScope;
  deviceId?: number;
  profile?: number;
  mergeKey?: string;
  mergeWindowMs?: number;
  undo: () => Promise<void> | void;
  redo: () => Promise<void> | void;
}

export interface HistoryEntry extends HistoryEntryInput {
  id: number;
  timestamp: number;
}

export interface HistoryReplayResult {
  entry: HistoryEntry;
  switchedProfile: boolean;
}

export interface UseHistoryStackOptions {
  maxEntries?: number;
  /** Called before popping an entry (e.g. flush debounced key writes so they land on the stack first). */
  onBeforeReplay?: () => Promise<void>;
  /**
   * Called before replaying a hardware entry whose `profile` differs from the active one.
   * Return `{ ok: true, switched: boolean }` to proceed, or `{ ok: false, switched: false }` to abort.
   */
  ensureProfile?: (
    profile: number,
    deviceId?: number
  ) => Promise<{ ok: boolean; switched: boolean }>;
}

interface ActiveGroup {
  label: string;
  entries: HistoryEntryInput[];
}

export interface HistoryStackApi {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string | null;
  redoLabel: string | null;
  undoProfile: number | undefined;
  redoProfile: number | undefined;
  isReplaying: boolean;
  isReplayingRef: React.MutableRefObject<boolean>;
  push: (entry: HistoryEntryInput) => void;
  runHistoryGroup: <T>(label: string, fn: () => Promise<T> | T) => Promise<T>;
  undo: () => Promise<HistoryReplayResult | null>;
  redo: () => Promise<HistoryReplayResult | null>;
  clearHardware: () => void;
  clearAll: () => void;
}

const DEFAULT_MAX_ENTRIES = 50;
const DEFAULT_MERGE_WINDOW_MS = 600;

export function useHistoryStack(options: UseHistoryStackOptions = {}): HistoryStackApi {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const nextIdRef = useRef(1);
  const isReplayingRef = useRef(false);
  const activeGroupRef = useRef<ActiveGroup | null>(null);

  const [isReplaying, setIsReplaying] = useState(false);
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const commitEntry = useCallback(
    (input: HistoryEntryInput) => {
      const now = Date.now();
      const stack = undoStackRef.current;
      const top = stack[stack.length - 1];
      const mergeWindow = input.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS;

      if (
        input.mergeKey &&
        top &&
        top.mergeKey === input.mergeKey &&
        top.scope === input.scope &&
        top.profile === input.profile &&
        top.deviceId === input.deviceId &&
        now - top.timestamp <= mergeWindow
      ) {
        stack[stack.length - 1] = {
          ...top,
          label: input.label,
          timestamp: now,
          redo: input.redo,
        };
      } else {
        const entry: HistoryEntry = {
          ...input,
          id: nextIdRef.current++,
          timestamp: now,
        };
        const next = stack.length >= maxEntries ? stack.slice(stack.length - maxEntries + 1) : stack.slice();
        next.push(entry);
        undoStackRef.current = next;
      }

      if (redoStackRef.current.length > 0) {
        redoStackRef.current = [];
      }
      bump();
    },
    [maxEntries, bump]
  );

  const push = useCallback(
    (input: HistoryEntryInput) => {
      if (isReplayingRef.current) return;
      if (activeGroupRef.current) {
        activeGroupRef.current.entries.push(input);
        return;
      }
      commitEntry(input);
    },
    [commitEntry]
  );

  const runHistoryGroup = useCallback(
    async <T,>(label: string, fn: () => Promise<T> | T): Promise<T> => {
      if (isReplayingRef.current || activeGroupRef.current) {
        return await fn();
      }
      const group: ActiveGroup = { label, entries: [] };
      activeGroupRef.current = group;
      try {
        return await fn();
      } finally {
        activeGroupRef.current = null;
        const collected = group.entries;
        if (collected.length === 1) {
          commitEntry({
            ...collected[0],
            label: label || collected[0].label,
            mergeKey: undefined,
          });
        } else if (collected.length > 1) {
          const scope: HistoryScope = collected.some((e) => e.scope === 'hardware')
            ? 'hardware'
            : 'host';
          const firstHw = collected.find((e) => e.scope === 'hardware');
          commitEntry({
            label,
            scope,
            deviceId: firstHw?.deviceId,
            profile: firstHw?.profile,
            undo: async () => {
              for (let i = collected.length - 1; i >= 0; i--) {
                await collected[i].undo();
              }
            },
            redo: async () => {
              for (let i = 0; i < collected.length; i++) {
                await collected[i].redo();
              }
            },
          });
        }
      }
    },
    [commitEntry]
  );

  const replay = useCallback(
    async (direction: 'undo' | 'redo'): Promise<HistoryReplayResult | null> => {
      if (isReplayingRef.current) return null;

      isReplayingRef.current = true;
      setIsReplaying(true);
      try {
        // Flush any debounced writes first (temporarily allowing them to push onto the stack)
        if (optionsRef.current.onBeforeReplay) {
          isReplayingRef.current = false;
          try {
            await optionsRef.current.onBeforeReplay();
          } finally {
            isReplayingRef.current = true;
          }
        }

        const source = direction === 'undo' ? undoStackRef.current : redoStackRef.current;
        if (source.length === 0) return null;
        const entry = source[source.length - 1];

        let switchedProfile = false;
        if (
          entry.scope === 'hardware' &&
          entry.profile !== undefined &&
          optionsRef.current.ensureProfile
        ) {
          const res = await optionsRef.current.ensureProfile(entry.profile, entry.deviceId);
          if (!res.ok) return null;
          switchedProfile = res.switched;
        }

        // Pop from source before running; restore if it throws
        if (direction === 'undo') {
          undoStackRef.current = undoStackRef.current.slice(0, -1);
        } else {
          redoStackRef.current = redoStackRef.current.slice(0, -1);
        }

        try {
          if (direction === 'undo') {
            await entry.undo();
          } else {
            await entry.redo();
          }
        } catch (err) {
          if (direction === 'undo') {
            undoStackRef.current = [...undoStackRef.current, entry];
          } else {
            redoStackRef.current = [...redoStackRef.current, entry];
          }
          bump();
          throw err;
        }

        if (direction === 'undo') {
          const nextRedo =
            redoStackRef.current.length >= maxEntries
              ? redoStackRef.current.slice(redoStackRef.current.length - maxEntries + 1)
              : redoStackRef.current.slice();
          nextRedo.push(entry);
          redoStackRef.current = nextRedo;
        } else {
          const nextUndo =
            undoStackRef.current.length >= maxEntries
              ? undoStackRef.current.slice(undoStackRef.current.length - maxEntries + 1)
              : undoStackRef.current.slice();
          nextUndo.push(entry);
          undoStackRef.current = nextUndo;
        }

        bump();
        return { entry, switchedProfile };
      } finally {
        isReplayingRef.current = false;
        setIsReplaying(false);
      }
    },
    [maxEntries, bump]
  );

  const undo = useCallback(() => replay('undo'), [replay]);
  const redo = useCallback(() => replay('redo'), [replay]);

  const clearHardware = useCallback(() => {
    const nextUndo = undoStackRef.current.filter((e) => e.scope !== 'hardware');
    const nextRedo = redoStackRef.current.filter((e) => e.scope !== 'hardware');
    if (
      nextUndo.length !== undoStackRef.current.length ||
      nextRedo.length !== redoStackRef.current.length
    ) {
      undoStackRef.current = nextUndo;
      redoStackRef.current = nextRedo;
      bump();
    }
  }, [bump]);

  const clearAll = useCallback(() => {
    if (undoStackRef.current.length > 0 || redoStackRef.current.length > 0) {
      undoStackRef.current = [];
      redoStackRef.current = [];
      bump();
    }
  }, [bump]);

  const undoTop = undoStackRef.current[undoStackRef.current.length - 1];
  const redoTop = redoStackRef.current[redoStackRef.current.length - 1];

  return {
    canUndo: undoStackRef.current.length > 0,
    canRedo: redoStackRef.current.length > 0,
    undoCount: undoStackRef.current.length,
    redoCount: redoStackRef.current.length,
    undoLabel: undoTop?.label ?? null,
    redoLabel: redoTop?.label ?? null,
    undoProfile: undoTop?.scope === 'hardware' ? undoTop.profile : undefined,
    redoProfile: redoTop?.scope === 'hardware' ? redoTop.profile : undefined,
    isReplaying,
    isReplayingRef,
    push,
    runHistoryGroup,
    undo,
    redo,
    clearHardware,
    clearAll,
  };
}
