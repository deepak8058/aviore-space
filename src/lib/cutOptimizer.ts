/**
 * Aviore.space — cut optimization engines (pure TypeScript, no DOM access except
 * btoa/atob in the share helpers, which are wrapped in try/catch).
 */

const EPS = 1e-6;

/** Hard cap on expanded pieces so huge quantities can never freeze the browser. */
export const MAX_PIECES = 250;

/* -------------------------------------------------------------------------- */
/*  Shared helpers                                                            */
/* -------------------------------------------------------------------------- */

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function round(value: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * f) / f;
}

/** Encode any JSON-serialisable state into a URL-safe-ish base64 string. */
export function encodeState(state: unknown): string {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(state));
    let bin = "";
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin);
  } catch {
    return "";
  }
}

/** Decode a string produced by encodeState. Returns null on any failure. */
export function decodeState<T = unknown>(encoded: string): T | null {
  try {
    const bin = atob(encoded.replace(/ /g, "+"));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  2D Maximal Rectangles (MaxRects) bin-packing with kerf + remnants         */
/* -------------------------------------------------------------------------- */

export interface EdgeBanding {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}

export const NO_BANDING: EdgeBanding = {
  top: false,
  bottom: false,
  left: false,
  right: false,
};

export interface SheetPart {
  id: string;
  label: string;
  width: number;
  height: number;
  qty: number;
  lockOrientation: boolean;
  edgeBanding: EdgeBanding;
}

export interface SheetOptimizerInput {
  sheetWidth: number;
  sheetHeight: number;
  kerf: number;
  parts: SheetPart[];
}

export interface PlacedPiece {
  partId: string;
  label: string;
  x: number;
  y: number;
  /** Width as placed on the sheet (after any rotation). */
  width: number;
  /** Height as placed on the sheet (after any rotation). */
  height: number;
  rotated: boolean;
  originalWidth: number;
  originalHeight: number;
  /** Edge banding mapped to the placed orientation. */
  edges: EdgeBanding;
}

/** A usable leftover rectangle (real dimensions, kerf already deducted). */
export interface Remnant {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedSheet {
  index: number;
  pieces: PlacedPiece[];
  /** Largest non-overlapping usable offcut rectangles, biggest first. */
  remnants: Remnant[];
  usedArea: number;
  efficiency: number;
}

export interface UnplacedPart {
  partId: string;
  label: string;
  width: number;
  height: number;
  count: number;
  reason: string;
}

export interface SheetOptimizationResult {
  sheets: PlacedSheet[];
  unplacedParts: UnplacedPart[];
  sheetWidth: number;
  sheetHeight: number;
  piecesPlaced: number;
  placedArea: number;
  /** Material efficiency, 0-100. */
  efficiency: number;
  /** Waste, 0-100. */
  waste: number;
  /** Total linear edge banding, in the same unit as the inputs. */
  totalEdgeBanding: number;
  /** Largest single remnant across all sheets, if any is usable. */
  largestRemnant: (Remnant & { sheet: number }) | null;
  /** Which sort + placement heuristic produced the winning layout. */
  strategy: string;
}

interface Piece {
  part: SheetPart;
  w: number;
  h: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Bin {
  free: Rect[];
  pieces: PlacedPiece[];
}

interface Orientation {
  w: number;
  h: number;
  rotated: boolean;
}

type Heuristic = "BSSF" | "BAF";

/** Rotating a piece 90° clockwise moves top→right, right→bottom, bottom→left, left→top. */
function rotateBanding(e: EdgeBanding): EdgeBanding {
  return { top: e.left, right: e.top, bottom: e.right, left: e.bottom };
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w - EPS &&
    a.x + a.w > b.x + EPS &&
    a.y < b.y + b.h - EPS &&
    a.y + a.h > b.y + EPS
  );
}

function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.w <= outer.x + outer.w + EPS &&
    inner.y + inner.h <= outer.y + outer.h + EPS
  );
}

/** Removes degenerate rectangles and any rectangle fully contained in another. */
function pruneRects(rects: Rect[]): Rect[] {
  const valid = rects.filter((r) => r.w > EPS && r.h > EPS);
  const out: Rect[] = [];
  for (let i = 0; i < valid.length; i++) {
    let dead = false;
    for (let j = 0; j < valid.length; j++) {
      if (i === j) continue;
      if (rectContains(valid[j], valid[i])) {
        // Strictly contained, or an exact duplicate (keep the first copy only).
        if (!rectContains(valid[i], valid[j]) || j < i) {
          dead = true;
          break;
        }
      }
    }
    if (!dead) out.push(valid[i]);
  }
  return out;
}

/**
 * Splits every free rectangle that overlaps `used` into up to four maximal
 * rectangles (left / right / top / bottom of the used area), then prunes.
 */
function splitFreeRects(free: Rect[], used: Rect): Rect[] {
  const next: Rect[] = [];
  for (const f of free) {
    if (!rectsIntersect(f, used)) {
      next.push(f);
      continue;
    }
    if (used.x > f.x + EPS) {
      next.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h });
    }
    if (used.x + used.w < f.x + f.w - EPS) {
      next.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - (used.x + used.w), h: f.h });
    }
    if (used.y > f.y + EPS) {
      next.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y });
    }
    if (used.y + used.h < f.y + f.h - EPS) {
      next.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - (used.y + used.h) });
    }
  }
  return pruneRects(next);
}

function orientationsFor(p: Piece, sheetW: number, sheetH: number): Orientation[] {
  const list: Orientation[] = [{ w: p.w, h: p.h, rotated: false }];
  if (!p.part.lockOrientation && Math.abs(p.w - p.h) > EPS) {
    list.push({ w: p.h, h: p.w, rotated: true });
  }
  return list.filter((o) => o.w <= sheetW + EPS && o.h <= sheetH + EPS);
}

/**
 * Kerf handling: every piece is inflated by `kerf` on its right and bottom
 * edges, and the sheet is inflated by the same amount, so two neighbouring
 * pieces are always separated by exactly one kerf while pieces touching the
 * sheet edge lose nothing.
 */
function tryPlace(
  bin: Bin,
  piece: Piece,
  opts: Orientation[],
  kerf: number,
  heuristic: Heuristic
): boolean {
  let best: { f: Rect; o: Orientation } | null = null;
  let bestScore: [number, number] | null = null;

  for (const f of bin.free) {
    for (const o of opts) {
      const pw = o.w + kerf;
      const ph = o.h + kerf;
      if (pw > f.w + EPS || ph > f.h + EPS) continue;
      const leftoverW = f.w - pw;
      const leftoverH = f.h - ph;
      const short = Math.min(leftoverW, leftoverH);
      const long = Math.max(leftoverW, leftoverH);
      const score: [number, number] =
        heuristic === "BSSF" ? [short, long] : [f.w * f.h - pw * ph, short];
      if (
        bestScore === null ||
        score[0] < bestScore[0] - EPS ||
        (Math.abs(score[0] - bestScore[0]) <= EPS && score[1] < bestScore[1] - EPS)
      ) {
        bestScore = score;
        best = { f, o };
      }
    }
  }

  if (!best) return false;

  const { f, o } = best;
  const edges = piece.part.edgeBanding || NO_BANDING;
  bin.pieces.push({
    partId: piece.part.id,
    label: piece.part.label,
    x: f.x,
    y: f.y,
    width: o.w,
    height: o.h,
    rotated: o.rotated,
    originalWidth: piece.w,
    originalHeight: piece.h,
    edges: o.rotated ? rotateBanding(edges) : { ...edges },
  });
  bin.free = splitFreeRects(bin.free, { x: f.x, y: f.y, w: o.w + kerf, h: o.h + kerf });
  return true;
}

function packMaxRects(
  pieces: Piece[],
  sheetW: number,
  sheetH: number,
  kerf: number,
  heuristic: Heuristic
): Bin[] {
  const bins: Bin[] = [];
  const newBin = (): Bin => ({
    free: [{ x: 0, y: 0, w: sheetW + kerf, h: sheetH + kerf }],
    pieces: [],
  });

  for (const piece of pieces) {
    const opts = orientationsFor(piece, sheetW, sheetH);
    if (opts.length === 0) continue;
    let placed = false;
    for (const bin of bins) {
      if (tryPlace(bin, piece, opts, kerf, heuristic)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      const bin = newBin();
      bins.push(bin);
      tryPlace(bin, piece, opts, kerf, heuristic);
    }
  }
  return bins;
}

/**
 * Picks the largest usable, non-overlapping remnant rectangles from a bin's
 * free list. After each pick the picked area (plus its kerf) is carved out of
 * the remaining free rectangles so remnants never overlap each other.
 */
function extractRemnants(free: Rect[], kerf: number, sheetW: number, sheetH: number): Remnant[] {
  const minSide = Math.min(sheetW, sheetH) * 0.05;
  const minArea = sheetW * sheetH * 0.015;
  let pool = free.map((r) => ({ ...r }));
  const out: Remnant[] = [];

  while (out.length < 6) {
    let pick: Rect | null = null;
    let pickArea = 0;
    for (const r of pool) {
      const rw = r.w - kerf;
      const rh = r.h - kerf;
      if (rw <= EPS || rh <= EPS) continue;
      if (Math.min(rw, rh) < minSide || rw * rh < minArea) continue;
      if (rw * rh > pickArea) {
        pickArea = rw * rh;
        pick = r;
      }
    }
    if (!pick) break;
    out.push({ x: pick.x, y: pick.y, width: pick.w - kerf, height: pick.h - kerf });
    pool = splitFreeRects(pool, pick);
  }
  return out;
}

interface Strategy {
  name: string;
  sort: (a: Piece, b: Piece) => number;
  heuristic: Heuristic;
}

const SORTERS: Array<{ name: string; sort: (a: Piece, b: Piece) => number }> = [
  {
    name: "Area ↓",
    sort: (a, b) => b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h),
  },
  {
    name: "Max side ↓",
    sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
  },
];

const HEURISTICS: Array<{ name: string; h: Heuristic }> = [
  { name: "Best Short Side Fit", h: "BSSF" },
  { name: "Best Area Fit", h: "BAF" },
];

export function optimizeSheets(input: SheetOptimizerInput): SheetOptimizationResult {
  const sheetW = Number(input.sheetWidth);
  const sheetH = Number(input.sheetHeight);
  const kerf = Math.max(0, Number(input.kerf) || 0);
  const sheetValid = sheetW > 0 && sheetH > 0;
  const sheetArea = sheetValid ? sheetW * sheetH : 0;

  const pieces: Piece[] = [];
  const unplacedMap = new Map<string, UnplacedPart>();

  const markUnplaced = (part: SheetPart, count: number, reason: string) => {
    const existing = unplacedMap.get(part.id);
    if (existing) {
      existing.count += count;
    } else {
      unplacedMap.set(part.id, {
        partId: part.id,
        label: part.label || "Untitled part",
        width: part.width,
        height: part.height,
        count,
        reason,
      });
    }
  };

  for (const part of input.parts || []) {
    const qty = Math.floor(Number(part.qty));
    if (!(qty > 0)) continue;
    const w = Number(part.width);
    const h = Number(part.height);
    if (!(w > 0) || !(h > 0)) {
      markUnplaced(part, qty, "Width and height must be greater than 0");
      continue;
    }
    if (!sheetValid) {
      markUnplaced(part, qty, "Sheet size is invalid");
      continue;
    }
    const fitsAsIs = w <= sheetW + EPS && h <= sheetH + EPS;
    const fitsRotated = h <= sheetW + EPS && w <= sheetH + EPS;
    if (!fitsAsIs && !(fitsRotated && !part.lockOrientation)) {
      markUnplaced(
        part,
        qty,
        fitsRotated && part.lockOrientation
          ? "Only fits if rotated, but orientation is locked"
          : "Larger than the sheet"
      );
      continue;
    }
    const room = Math.max(0, MAX_PIECES - pieces.length);
    const take = Math.min(qty, room);
    for (let i = 0; i < take; i++) pieces.push({ part, w, h });
    if (take < qty) markUnplaced(part, qty - take, `Piece limit (${MAX_PIECES}) reached`);
  }

  // Four passes: 2 sort orders × 2 placement heuristics. Keep the best layout:
  // fewest sheets, then highest utilisation, then the biggest reusable remnant.
  let bestBins: Bin[] = [];
  let strategyName = "";

  if (pieces.length > 0 && sheetValid) {
    const strategies: Strategy[] = [];
    for (const s of SORTERS) {
      for (const hh of HEURISTICS) {
        strategies.push({ name: `${s.name} · ${hh.name}`, sort: s.sort, heuristic: hh.h });
      }
    }

    let bestKey: [number, number, number] | null = null;
    for (const st of strategies) {
      const bins = packMaxRects([...pieces].sort(st.sort), sheetW, sheetH, kerf, st.heuristic);
      let placedArea = 0;
      for (const b of bins) for (const p of b.pieces) placedArea += p.width * p.height;
      const utilisation = bins.length > 0 ? placedArea / (bins.length * sheetArea) : 0;
      let largest = 0;
      for (const b of bins) {
        for (const r of extractRemnants(b.free, kerf, sheetW, sheetH)) {
          largest = Math.max(largest, r.width * r.height);
        }
      }
      const key: [number, number, number] = [bins.length, -utilisation, -largest];
      let better = false;
      if (bestKey === null) {
        better = true;
      } else if (key[0] !== bestKey[0]) {
        better = key[0] < bestKey[0];
      } else if (Math.abs(key[1] - bestKey[1]) > 1e-9) {
        better = key[1] < bestKey[1];
      } else {
        better = key[2] < bestKey[2] - EPS;
      }
      if (better) {
        bestKey = key;
        bestBins = bins;
        strategyName = st.name;
      }
    }
  }

  let placedArea = 0;
  let piecesPlaced = 0;
  let totalEdgeBanding = 0;
  let largestRemnant: (Remnant & { sheet: number }) | null = null;

  const sheets: PlacedSheet[] = bestBins.map((bin, i) => {
    let used = 0;
    for (const p of bin.pieces) {
      used += p.width * p.height;
      piecesPlaced += 1;
      const e = p.edges;
      // Banding lengths use the part's own (unrotated) dimensions.
      const ow = p.originalWidth;
      const oh = p.originalHeight;
      const original = p.rotated
        ? { top: e.right, right: e.bottom, bottom: e.left, left: e.top }
        : e;
      totalEdgeBanding +=
        (original.top ? ow : 0) +
        (original.bottom ? ow : 0) +
        (original.left ? oh : 0) +
        (original.right ? oh : 0);
    }
    placedArea += used;

    const remnants = extractRemnants(bin.free, kerf, sheetW, sheetH);
    for (const r of remnants) {
      if (!largestRemnant || r.width * r.height > largestRemnant.width * largestRemnant.height) {
        largestRemnant = { ...r, sheet: i + 1 };
      }
    }

    return {
      index: i + 1,
      pieces: bin.pieces,
      remnants,
      usedArea: used,
      efficiency: sheetArea > 0 ? round((used / sheetArea) * 100) : 0,
    };
  });

  const stockArea = sheets.length * sheetArea;
  const efficiency = stockArea > 0 ? round((placedArea / stockArea) * 100) : 0;

  return {
    sheets,
    unplacedParts: Array.from(unplacedMap.values()),
    sheetWidth: sheetW,
    sheetHeight: sheetH,
    piecesPlaced,
    placedArea,
    efficiency,
    waste: stockArea > 0 ? round(100 - efficiency) : 0,
    totalEdgeBanding: round(totalEdgeBanding, 3),
    largestRemnant,
    strategy: strategyName,
  };
}

/* -------------------------------------------------------------------------- */
/*  1D First-Fit Decreasing linear cutting                                    */
/* -------------------------------------------------------------------------- */

export interface LinearItem {
  id: string;
  label: string;
  length: number;
  qty: number;
}

export interface LinearOptimizerInput {
  stockLength: number;
  kerf: number;
  items: LinearItem[];
}

export interface PlacedCut {
  itemId: string;
  label: string;
  start: number;
  length: number;
}

export interface PackedBar {
  index: number;
  cuts: PlacedCut[];
  /** Length consumed from the start of the bar (pieces + kerf between them). */
  used: number;
  /** Remaining offcut length. */
  leftover: number;
}

export interface UnplacedItem {
  itemId: string;
  label: string;
  length: number;
  count: number;
  reason: string;
}

export interface LinearOptimizationResult {
  bars: PackedBar[];
  unplacedItems: UnplacedItem[];
  stockLength: number;
  piecesPlaced: number;
  totalPieceLength: number;
  totalOffcut: number;
  efficiency: number;
  waste: number;
}

export function optimizeLinear(input: LinearOptimizerInput): LinearOptimizationResult {
  const stock = Number(input.stockLength);
  const kerf = Math.max(0, Number(input.kerf) || 0);
  const stockValid = stock > 0;

  const expanded: Array<{ item: LinearItem; length: number }> = [];
  const unplacedMap = new Map<string, UnplacedItem>();

  const markUnplaced = (item: LinearItem, count: number, reason: string) => {
    const existing = unplacedMap.get(item.id);
    if (existing) {
      existing.count += count;
    } else {
      unplacedMap.set(item.id, {
        itemId: item.id,
        label: item.label || "Untitled piece",
        length: item.length,
        count,
        reason,
      });
    }
  };

  for (const item of input.items || []) {
    const qty = Math.floor(Number(item.qty));
    if (!(qty > 0)) continue;
    const len = Number(item.length);
    if (!(len > 0)) {
      markUnplaced(item, qty, "Length must be greater than 0");
      continue;
    }
    if (!stockValid) {
      markUnplaced(item, qty, "Stock length is invalid");
      continue;
    }
    if (len > stock + EPS) {
      markUnplaced(item, qty, "Longer than the stock bar");
      continue;
    }
    const room = Math.max(0, MAX_PIECES - expanded.length);
    const take = Math.min(qty, room);
    for (let i = 0; i < take; i++) expanded.push({ item, length: len });
    if (take < qty) markUnplaced(item, qty - take, `Piece limit (${MAX_PIECES}) reached`);
  }

  expanded.sort((a, b) => b.length - a.length);

  const bars: PackedBar[] = [];
  for (const piece of expanded) {
    let placed = false;
    for (const bar of bars) {
      const start = bar.cuts.length > 0 ? bar.used + kerf : 0;
      if (start + piece.length <= stock + EPS) {
        bar.cuts.push({
          itemId: piece.item.id,
          label: piece.item.label,
          start,
          length: piece.length,
        });
        bar.used = start + piece.length;
        placed = true;
        break;
      }
    }
    if (!placed) {
      bars.push({
        index: bars.length + 1,
        cuts: [
          { itemId: piece.item.id, label: piece.item.label, start: 0, length: piece.length },
        ],
        used: piece.length,
        leftover: 0,
      });
    }
  }

  let totalPieceLength = 0;
  let piecesPlaced = 0;
  let totalOffcut = 0;
  for (const bar of bars) {
    bar.leftover = round(Math.max(0, stock - bar.used), 3);
    totalOffcut += bar.leftover;
    for (const c of bar.cuts) {
      totalPieceLength += c.length;
      piecesPlaced += 1;
    }
  }

  const totalStock = bars.length * stock;
  const efficiency = totalStock > 0 ? round((totalPieceLength / totalStock) * 100) : 0;

  return {
    bars,
    unplacedItems: Array.from(unplacedMap.values()),
    stockLength: stock,
    piecesPlaced,
    totalPieceLength,
    totalOffcut: round(totalOffcut, 3),
    efficiency,
    waste: totalStock > 0 ? round(100 - efficiency) : 0,
  };
}
