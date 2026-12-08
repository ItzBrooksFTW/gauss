import { SWITCH_TYPES, mmToUnits, normalizeSwitchTypeId } from '../data/ukIsoLayout';

/**
 * Stock V509 DKS (Dynamic Keystroke, mode === 2) bitmask codec & state simulator.
 *
 * Verified directly against AT32F405 V509 firmware (`FUN_0800f2f4` + executor @ `0x080115xx`):
 * - `CMD 0x65 sub 0x04` (`dksActuationUnits`) is **Stage 1 (Shallow Press / Full Release)**,
 *   factory default `0x3C` (60 units = 0.30 mm). Normal `actuationUnits` (`sub 0x00`) is ignored in DKS mode.
 * - **Stage 2 (Deep / Bottom-Out & Partial Release)** is fixed by firmware at
 *   `min(maxTravel - 60, maxTravel - effectiveBottomDeadzone)` (~3.10–3.20 mm).
 * - `CMD 0x65 sub 0x08` stores 4 bytes per key (one byte per action slot 0..3):
 *   - bits `[1:0]` = Stage 1 (↓ Light Press, state 0 → 1)
 *   - bits `[3:2]` = Stage 2 (↓↓ Bottom Out, state 0/1/3 → 2)
 *   - bits `[5:4]` = Stage 3 (↑ Partial Release, state 2 → 3)
 *   - bits `[7:6]` = Stage 4 (↑↑ Full Release, state != 0 → 0)
 * - 2-bit stage values in V509 firmware:
 *   - `0` (`00`): Off / Release (clears `0x4000` continuous hold -> immediate Key UP)
 *   - `1` (`01`): Tap (Key DOWN + auto Key UP after 1–5 tick pulse)
 *   - `2` (`10`): Legacy single-stage hold (delayed release; Stage 2's `0x0040` bit is not cleared if Stage 3 is skipped!)
 *   - `3` (`11`): Continuous Hold Span (`0x4000`) — held across consecutive `3` stages until a stage with `0` or Stage 4.
 *     Stage 4 ignores `2` and `3`.
 *
 * Gauss always encodes Hold spans using `3` (`0x4000`) so they have zero stuck-key risk on fast
 * Stage 2→4 snap releases and zero extra release delay, while decoding both `2` and `3` for full
 * compatibility with configs created in Akko Cloud Driver.
 */

export type DksStage = 0 | 1 | 2 | 3;

export interface DksSpan {
  start: 0 | 1 | 2;
  /** Release stage boundary (strictly greater than `start`). */
  end: 1 | 2 | 3;
}

export interface DksRowModel {
  taps: DksStage[];
  spans: DksSpan[];
}

export type DksFirmwareState = 0 | 1 | 2 | 3;

export function getStageBits(byte: number, stage: DksStage): number {
  return (byte >>> (stage * 2)) & 0x03;
}

/** Decode a V509 `sub 0x08` action byte into clean UI taps and hold spans. */
export function decodeDksByte(byte: number): DksRowModel {
  const b = byte & 0xff;
  const v = [
    b & 0x03,
    (b >>> 2) & 0x03,
    (b >>> 4) & 0x03,
    (b >>> 6) & 0x03,
  ];

  const taps: DksStage[] = [];
  for (let s = 0; s < 4; s++) {
    if (v[s] === 1) taps.push(s as DksStage);
  }

  const spans: DksSpan[] = [];
  let s = 0;
  while (s < 3) {
    if (v[s] === 2 || v[s] === 3) {
      const start = s as 0 | 1 | 2;
      let cur = s + 1;
      while (cur < 3 && (v[cur] === 2 || v[cur] === 3)) {
        cur++;
      }
      spans.push({ start, end: cur as 1 | 2 | 3 });
      s = cur;
    } else {
      s++;
    }
  }

  return { taps, spans };
}

/** Encode a clean `DksRowModel` into a V509 `sub 0x08` byte using `3` (`0x4000`) for all holds. */
export function encodeDksRow(model: DksRowModel): number {
  const v: [number, number, number, number] = [0, 0, 0, 0];

  for (const span of model.spans) {
    const start = Math.max(0, Math.min(2, span.start));
    const end = Math.max(start + 1, Math.min(3, span.end));
    for (let s = start; s < end; s++) {
      v[s] = 3;
    }
  }

  for (const tap of model.taps) {
    // Only write a tap if this stage isn't occupied by a span or a span's release boundary
    const blockedBySpan = model.spans.some((sp) => tap >= sp.start && tap <= sp.end);
    if (!blockedBySpan) {
      v[tap] = 1;
    }
  }

  return ((v[0] & 3) | ((v[1] & 3) << 2) | ((v[2] & 3) << 4) | ((v[3] & 3) << 6)) & 0xff;
}

/** Toggle a single-stage Tap at `stage`. Clears any hold span overlapping `stage`. */
export function toggleDksTap(byte: number, stage: DksStage): number {
  const model = decodeDksByte(byte);
  const hadTap = model.taps.includes(stage);
  const nextSpans = model.spans.filter((sp) => stage < sp.start || stage > sp.end);
  const nextTaps = hadTap
    ? model.taps.filter((t) => t !== stage)
    : [...model.taps, stage].sort((a, b) => a - b);
  return encodeDksRow({ taps: nextTaps, spans: nextSpans });
}

/** Create or update a Hold span between two stages (order-independent). */
export function setDksSpan(byte: number, fromStage: DksStage, toStage: DksStage): number {
  const start = Math.min(fromStage, toStage) as DksStage;
  const end = Math.max(fromStage, toStage) as DksStage;
  if (start === end) {
    return toggleDksTap(byte, start);
  }
  const model = decodeDksByte(byte);
  const nextSpans = model.spans.filter((sp) => sp.end < start || sp.start > end);
  nextSpans.push({ start: start as 0 | 1 | 2, end: end as 1 | 2 | 3 });
  nextSpans.sort((a, b) => a.start - b.start);

  const nextTaps = model.taps.filter((t) => t < start || t > end);
  return encodeDksRow({ taps: nextTaps, spans: nextSpans });
}

/** Remove an existing Hold span from a row byte. */
export function removeDksSpan(byte: number, start: 0 | 1 | 2, end: 1 | 2 | 3): number {
  const model = decodeDksByte(byte);
  return encodeDksRow({
    taps: model.taps,
    spans: model.spans.filter((sp) => !(sp.start === start && sp.end === end)),
  });
}

/** Resize an existing Hold span (replacing `oldSpan` with `newStart..newEnd`). */
export function resizeDksSpan(
  byte: number,
  oldStart: 0 | 1 | 2,
  oldEnd: 1 | 2 | 3,
  newA: DksStage,
  newB: DksStage
): number {
  const withoutOld = removeDksSpan(byte, oldStart, oldEnd);
  if (newA === newB) {
    // Collapsed span onto a single node -> convert into a single Tap at that node
    const model = decodeDksByte(withoutOld);
    const nextTaps = model.taps.includes(newA)
      ? model.taps
      : [...model.taps, newA].sort((a, b) => a - b);
    return encodeDksRow({ taps: nextTaps, spans: model.spans });
  }
  return setDksSpan(withoutOld, newA, newB);
}

/**
 * Exact V509 Stage 2 (Deep / Bottom-Out) threshold in internal units (`1 unit = 0.005 mm`).
 * From `FUN_0800f2f4` L194–211, L390–392, L466:
 *   `Stage 2 = min(maxTravel - 60, maxTravel - effectiveBottomDeadzone)`
 */
export function getDksDeepPointUnits(
  switchTypeId: number,
  bottomDeadzoneUnits: number,
  antiJitter: boolean,
  stabilizerLevel: number,
  unitsPerMm = 200,
  profileMaxTravelMm?: number,
  supportsSwitchTypes = true
): { maxTravelUnits: number; deepUnits: number } {
  const sw = supportsSwitchTypes
    ? SWITCH_TYPES.find((s) => s.id === normalizeSwitchTypeId(switchTypeId))
    : undefined;
  const maxTravelMm =
    sw?.maxTravelMm ??
    (typeof profileMaxTravelMm === 'number' && profileMaxTravelMm > 0 ? profileMaxTravelMm : 3.4);
  const maxTravelUnits = mmToUnits(maxTravelMm, unitsPerMm);
  const stabilizerFloorUnits = mmToUnits(0.1 + Math.max(0, stabilizerLevel) * 0.05, unitsPerMm);
  const effectiveBotDz = antiJitter ? stabilizerFloorUnits : Math.max(0, bottomDeadzoneUnits);
  const p2ByBotDz = maxTravelUnits - effectiveBotDz;
  const p2ByFixedMargin = maxTravelUnits - mmToUnits(0.3, unitsPerMm); // 0.30 mm above bottom-out
  const deepUnits = Math.max(mmToUnits(0.4, unitsPerMm), Math.min(p2ByBotDz, p2ByFixedMargin));
  return { maxTravelUnits, deepUnits };
}

/**
 * Exact mirror of stock V509 `FUN_0800f2f4` DKS state transitions:
 * - `0` = Released (Stage 4 / Idle)
 * - `1` = Shallow Press (Stage 1 ↓)
 * - `2` = Bottom-Out Press (Stage 2 ↓↓)
 * - `3` = Partial Release (Stage 3 ↑)
 */
export function nextDksFirmwareState(
  prev: DksFirmwareState,
  travelUnits: number,
  shallowUnits: number,
  deepUnits: number
): DksFirmwareState {
  if (travelUnits <= shallowUnits) {
    return 0;
  }
  if (travelUnits >= deepUnits) {
    return 2;
  }
  // shallowUnits < travelUnits < deepUnits
  if (prev === 0) return 1;
  if (prev === 2) return 3;
  return prev;
}

/** Map a firmware state (`0..3`) to the stage column (`0=↓, 1=↓↓, 2=↑, 3=↑↑`). */
export function firmwareStateToStageColumn(state: DksFirmwareState): DksStage {
  if (state === 1) return 0;
  if (state === 2) return 1;
  if (state === 3) return 2;
  return 3;
}

/** Whether a DKS action row is actively holding a key down in the given firmware state. */
export function isDksRowHoldingInState(byte: number, state: DksFirmwareState): boolean {
  if (state === 0) return false;
  const col = firmwareStateToStageColumn(state);
  const val = getStageBits(byte, col);
  return val === 2 || val === 3;
}

/** Whether a DKS action row fires a Tap pulse upon transitioning into `nextState`. */
export function doesDksRowTapOnTransition(
  byte: number,
  prevState: DksFirmwareState,
  nextState: DksFirmwareState
): boolean {
  if (prevState === nextState) return false;
  const col = firmwareStateToStageColumn(nextState);
  return getStageBits(byte, col) === 1;
}

/** Verified V509 DKS preset constants (unit-independent mm thresholds). */
export const DKS_PRESETS = {
  /** Hold Slot 1 across [↓ Light → ↑↑ Release] (0x3F), Hold Slot 2 (LShift) across [↓↓ Bottom → ↑ Up] (0x0C) */
  WALK_SPRINT: {
    dksActuationMm: 1.0,
    dksActions: [0x3f, 0x0c, 0x00, 0x00] as [number, number, number, number],
    slot1Code: 0x00e10000, // Left Shift
  },
  /** Tap Slot 1 on ↓ Light Press and again on ↑↑ Full Release (0x41) */
  DOUBLE_TAP: {
    dksActuationMm: 1.0,
    dksActions: [0x41, 0x00, 0x00, 0x00] as [number, number, number, number],
  },
  /** Tap Slot 1 on ↓ Light Press (0x01), Hold Slot 2 while bottomed out [↓↓ Bottom → ↑ Up] (0x0C) */
  LIGHT_TAP_DEEP_HOLD: {
    dksActuationMm: 0.8,
    dksActions: [0x01, 0x0c, 0x00, 0x00] as [number, number, number, number],
    slot1Code: 0x00e10000, // Left Shift
  },
} as const;
