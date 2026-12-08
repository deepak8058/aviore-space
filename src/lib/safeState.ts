/**
 * Aviore.space — safe state loading.
 *
 * Everything that comes from outside the app (the ?s= share link and
 * localStorage) is untrusted. These parsers rebuild a brand-new, fully
 * validated state object from only the known fields, so malformed or
 * malicious data can never inject markup, crash the UI, or freeze the
 * browser with millions of pieces.
 */

import {
  MAX_PIECES,
  decodeState,
  encodeState,
  makeId,
  type EdgeBanding,
  type LinearItem,
  type SheetPart,
} from "./cutOptimizer";

/* ------------------------------- limits ----------------------------------- */

export const MAX_DIMENSION = 100_000;
const MAX_ENCODED_LENGTH = 40_000; // chars in ?s=
const MAX_STORED_LENGTH = 200_000; // chars read from localStorage
const MAX_PART_ROWS = 100;
const MAX_LABEL = 60;

/* ------------------------------ primitives -------------------------------- */

/** Strips HTML tags, angle brackets and control characters, and caps length. */
export function stripTags(input: unknown, max = MAX_LABEL): string {
  const s = typeof input === "string" ? input : typeof input === "number" ? String(input) : "";
  return s
    .replace(/<[^>]*>?/g, "")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * A part dimension: 0 means "blank row" and is kept; anything else is clamped
 * to 1 mm (0.04 in) … 100,000 units.
 */
function clampDim(v: unknown, unit: "mm" | "in"): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_DIMENSION, Math.max(unit === "mm" ? 1 : 0.04, n));
}

function safeId(v: unknown, used: Set<string>): string {
  let id = typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "";
  if (!id || used.has(id)) id = makeId();
  while (used.has(id)) id = makeId();
  used.add(id);
  return id;
}

function bool(v: unknown): boolean {
  return v === true;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asArray(v: unknown, cap: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, cap) : [];
}

/* --------------------------------- IO ------------------------------------- */

/** Reads and decodes ?s= from the address bar. Returns null if absent or too large. */
export function readSharedParam(): unknown | null {
  try {
    const s = new URLSearchParams(window.location.search).get("s");
    if (!s || s.length > MAX_ENCODED_LENGTH) return null;
    return decodeState<unknown>(s);
  } catch {
    return null;
  }
}

export function readLocal(key: string): unknown | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || raw.length > MAX_STORED_LENGTH) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function saveLocal(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable or full */
  }
}

/** Loads validated state: share link first, then localStorage. */
export function loadState<T>(storageKey: string, parse: (raw: unknown) => T | null): T | null {
  const shared = readSharedParam();
  if (shared !== null) {
    const parsed = parse(shared);
    if (parsed) {
      // Drop ?s= from the address bar so a later refresh uses the user's own saved edits.
      try {
        window.history.replaceState(null, "", window.location.pathname);
      } catch {
        /* ignore */
      }
      return parsed;
    }
  }
  const local = readLocal(storageKey);
  if (local !== null) {
    const parsed = parse(local);
    if (parsed) return parsed;
  }
  return null;
}

/** Drops ids and default/false flags so share links stay short (parsers re-create them). */
function compactForShare(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactForShare);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "id") continue;
      if (v === false || v === "") continue;
      if (k === "edgeBanding" && v && typeof v === "object" && !Object.values(v as object).some(Boolean)) continue;
      out[k] = compactForShare(v);
    }
    return out;
  }
  return value;
}

/** Longest share URL we hand out. Many servers and apps reject longer links (HTTP 431). */
export const MAX_SHARE_URL = 7000;

export function buildShareUrl(state: unknown): { url: string; tooLong: boolean } {
  const params = new URLSearchParams({ s: encodeState(compactForShare(state)) });
  const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  return { url, tooLong: url.length > MAX_SHARE_URL };
}

/* ----------------------------- 2D sheet cut ------------------------------- */

export interface SheetState {
  u: "mm" | "in";
  sw: number;
  sh: number;
  k: number;
  p: SheetPart[];
}

export function parseSheetState(raw: unknown): SheetState | null {
  const r = asRecord(raw);
  if (!r || (r.u !== "mm" && r.u !== "in")) return null;
  const u = r.u;
  const used = new Set<string>();
  let budget = MAX_PIECES;

  const p: SheetPart[] = asArray(r.p, MAX_PART_ROWS).map((item) => {
    const o = asRecord(item) ?? {};
    const eb = asRecord(o.edgeBanding) ?? {};
    const edgeBanding: EdgeBanding = {
      top: bool(eb.top),
      bottom: bool(eb.bottom),
      left: bool(eb.left),
      right: bool(eb.right),
    };
    const wanted = Math.floor(clampNumber(o.qty, 0, MAX_PIECES, 1));
    const qty = Math.min(wanted, budget);
    budget -= qty;
    return {
      id: safeId(o.id, used),
      label: stripTags(o.label),
      width: clampDim(o.width, u),
      height: clampDim(o.height, u),
      qty,
      lockOrientation: bool(o.lockOrientation),
      edgeBanding,
    };
  });

  return {
    u,
    sw: clampNumber(r.sw, 1, MAX_DIMENSION, u === "mm" ? 2440 : 96),
    sh: clampNumber(r.sh, 1, MAX_DIMENSION, u === "mm" ? 1220 : 48),
    k: clampNumber(r.k, 0, 1000, u === "mm" ? 3 : 0.125),
    p,
  };
}

/* ------------------------------ 1D linear cut ----------------------------- */

export interface LinearState {
  u: "mm" | "in";
  s: number;
  k: number;
  i: LinearItem[];
}

export function parseLinearState(raw: unknown): LinearState | null {
  const r = asRecord(raw);
  if (!r || (r.u !== "mm" && r.u !== "in")) return null;
  const u = r.u;
  const used = new Set<string>();
  let budget = MAX_PIECES;

  const i: LinearItem[] = asArray(r.i, MAX_PART_ROWS).map((item) => {
    const o = asRecord(item) ?? {};
    const wanted = Math.floor(clampNumber(o.qty, 0, MAX_PIECES, 1));
    const qty = Math.min(wanted, budget);
    budget -= qty;
    return {
      id: safeId(o.id, used),
      label: stripTags(o.label),
      length: clampDim(o.length, u),
      qty,
    };
  });

  return {
    u,
    s: clampNumber(r.s, 1, MAX_DIMENSION, u === "mm" ? 2400 : 96),
    k: clampNumber(r.k, 0, 1000, u === "mm" ? 3 : 0.125),
    i,
  };
}

/* ------------------------------- room planner ----------------------------- */

export type RoomUnit = "ft" | "m";
export type Wall = "top" | "bottom" | "left" | "right";
export type ObsKind = "pillar" | "closet" | "window";

export interface Item {
  id: string;
  label: string;
  /** Footprint in metres: w along X, l along Y. */
  w: number;
  l: number;
  x: number;
  y: number;
  hue: number;
}

export interface Obstacle {
  id: string;
  kind: ObsKind;
  label: string;
  /** Width along X, depth along Y, in metres. */
  w: number;
  d: number;
  x: number;
  y: number;
}

export interface Door {
  id: string;
  wall: Wall;
  /** Metres from the wall's start corner. */
  offset: number;
  width: number;
  swing: "in" | "out";
  hinge: "start" | "end";
}

export interface RoomState {
  u: RoomUnit;
  rw: number;
  rl: number;
  items: Item[];
  obstacles: Obstacle[];
  doors: Door[];
}

export function defaultRoomState(): RoomState {
  return {
    u: "ft",
    rw: 12,
    rl: 14,
    items: [],
    obstacles: [],
    doors: [{ id: "door-1", wall: "bottom", offset: 0.3, width: 0.9, swing: "in", hinge: "start" }],
  };
}

const WALLS: Wall[] = ["top", "bottom", "left", "right"];
const KINDS: ObsKind[] = ["pillar", "closet", "window"];

/** Room dimensions: blank (0) or 0.3 – 1000 ft/m. */
function clampRoom(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  if (n <= 0) return 0;
  return Math.min(1000, Math.max(0.3, n));
}

export function parseRoomState(raw: unknown): RoomState | null {
  const r = asRecord(raw);
  if (!r || (r.u !== "ft" && r.u !== "m")) return null;
  const used = new Set<string>();

  const items: Item[] = asArray(r.items, 100).map((item) => {
    const o = asRecord(item) ?? {};
    return {
      id: safeId(o.id, used),
      label: stripTags(o.label, 40) || "Item",
      w: clampNumber(o.w, 0.05, 100, 1),
      l: clampNumber(o.l, 0.05, 100, 1),
      x: clampNumber(o.x, 0, 1000, 0),
      y: clampNumber(o.y, 0, 1000, 0),
      hue: Math.round(clampNumber(o.hue, 0, 359, 160)),
    };
  });

  const obstacles: Obstacle[] = asArray(r.obstacles, 60).map((item) => {
    const o = asRecord(item) ?? {};
    return {
      id: safeId(o.id, used),
      kind: KINDS.includes(o.kind as ObsKind) ? (o.kind as ObsKind) : "pillar",
      label: stripTags(o.label, 40) || "Obstacle",
      w: clampNumber(o.w, 0.05, 100, 0.3),
      d: clampNumber(o.d, 0.05, 100, 0.3),
      x: clampNumber(o.x, 0, 1000, 0),
      y: clampNumber(o.y, 0, 1000, 0),
    };
  });

  const doors: Door[] = asArray(r.doors, 20).map((item) => {
    const o = asRecord(item) ?? {};
    return {
      id: safeId(o.id, used),
      wall: WALLS.includes(o.wall as Wall) ? (o.wall as Wall) : "bottom",
      offset: clampNumber(o.offset, 0, 1000, 0),
      width: clampNumber(o.width, 0.3, 10, 0.9),
      swing: o.swing === "out" ? "out" : "in",
      hinge: o.hinge === "end" ? "end" : "start",
    };
  });

  return {
    u: r.u,
    rw: clampRoom(r.rw, 12),
    rl: clampRoom(r.rl, 14),
    items,
    obstacles,
    doors,
  };
}
