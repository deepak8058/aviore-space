"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  DoorOpen,
  Download,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Link2,
  Plus,
  Printer,
  RotateCw,
  Trash2,
} from "lucide-react";
import { makeId, round } from "@/lib/cutOptimizer";
import {
  buildShareUrl,
  defaultRoomState,
  loadState,
  parseRoomState,
  type Door,
  type Item,
  type ObsKind,
  type Obstacle,
  type RoomState,
  type RoomUnit as Unit,
  type Wall,
} from "@/lib/safeState";

/* ---------------------------------- types --------------------------------- */

type SelKind = "item" | "obstacle" | "door";
type Tab = "furniture" | "structure" | "room" | "list";
type CalcState = RoomState;

interface Rect {
  x: number;
  y: number;
  w: number;
  l: number;
}

interface Sector {
  hx: number;
  hy: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  r: number;
}

/* -------------------------------- constants ------------------------------- */

const STORAGE_KEY = "aviore:room-space:v2";
const FT = 0.3048;
const EPS = 1e-6;
const GAP = 0.03;
const WALL_SNAP = 0.12;

const PRESETS: Array<{ label: string; w: number; l: number }> = [
  { label: "Queen Bed", w: 1.52, l: 2.03 },
  { label: "King Bed", w: 1.93, l: 2.03 },
  { label: "Single Bed", w: 0.99, l: 1.91 },
  { label: "3-Seater Sofa", w: 2.1, l: 0.95 },
  { label: "Work Desk", w: 1.4, l: 0.7 },
  { label: "Wardrobe", w: 1.2, l: 0.6 },
  { label: "Dining Table", w: 1.8, l: 0.9 },
  { label: "Storage Box", w: 0.6, l: 0.6 },
];

const OBS_DEFAULTS: Record<ObsKind, { label: string; w: number; d: number }> = {
  pillar: { label: "Pillar", w: 0.3, d: 0.3 },
  closet: { label: "Wall Closet", w: 1.8, d: 0.6 },
  window: { label: "Window", w: 1.2, d: 0.15 },
};

const WALL_LABEL: Record<Wall, string> = {
  top: "Top",
  bottom: "Bottom",
  left: "Left",
  right: "Right",
};

/* --------------------------------- helpers -------------------------------- */

const toMeters = (v: number, u: Unit) => (u === "ft" ? v * FT : v);
const fromMeters = (v: number, u: Unit) => (u === "ft" ? v / FT : v);
const fmt = (n: number, d = 2) => String(round(n, d));
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));


function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - EPS && a.x + a.w > b.x + EPS && a.y < b.y + b.l - EPS && a.y + a.l > b.y + EPS;
}

const obsRect = (o: Obstacle): Rect => ({ x: o.x, y: o.y, w: o.w, l: o.d });
const itemRect = (i: Item): Rect => ({ x: i.x, y: i.y, w: i.w, l: i.l });
/** Windows sit in the wall line and do not block floor space. */
const blocksFloor = (o: Obstacle) => o.kind !== "window";

function wallLength(wall: Wall, RW: number, RL: number): number {
  return wall === "top" || wall === "bottom" ? RW : RL;
}

/** Door opening geometry, hinge point, leaf direction and swing direction. */
function doorGeom(d: Door, RW: number, RL: number) {
  const len = wallLength(d.wall, RW, RL);
  const width = Math.min(d.width, len);
  const off = clamp(d.offset, 0, len - width);
  const horizontal = d.wall === "top" || d.wall === "bottom";
  let sx = 0;
  let sy = 0;
  let ex = 0;
  let ey = 0;
  let inx = 0;
  let iny = 0;
  if (d.wall === "top") {
    sx = off; sy = 0; ex = off + width; ey = 0; inx = 0; iny = 1;
  } else if (d.wall === "bottom") {
    sx = off; sy = RL; ex = off + width; ey = RL; inx = 0; iny = -1;
  } else if (d.wall === "left") {
    sx = 0; sy = off; ex = 0; ey = off + width; inx = 1; iny = 0;
  } else {
    sx = RW; sy = off; ex = RW; ey = off + width; inx = -1; iny = 0;
  }
  const hingeStart = d.hinge === "start";
  const hx = hingeStart ? sx : ex;
  const hy = hingeStart ? sy : ey;
  const tx = hingeStart ? ex : sx;
  const ty = hingeStart ? ey : sy;
  const dir = hingeStart ? 1 : -1;
  const ux = horizontal ? dir : 0;
  const uy = horizontal ? 0 : dir;
  const sign = d.swing === "in" ? 1 : -1;
  const nx = inx * sign;
  const ny = iny * sign;
  return {
    width,
    off,
    sx, sy, ex, ey,
    hx, hy, tx, ty,
    ux, uy, nx, ny,
    ox: hx + nx * width,
    oy: hy + ny * width,
    sector: { hx, hy, ux, uy, nx, ny, r: width } as Sector,
  };
}

function pointInSector(s: Sector, px: number, py: number): boolean {
  const dx = px - s.hx;
  const dy = py - s.hy;
  const a = dx * s.ux + dy * s.uy;
  const b = dx * s.nx + dy * s.ny;
  return a >= 0 && b >= 0 && a * a + b * b < s.r * s.r;
}

function sectorHitsRect(s: Sector, r: Rect): boolean {
  const corners: Array<[number, number]> = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x, r.y + r.l],
    [r.x + r.w, r.y + r.l],
  ];
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (const [px, py] of corners) {
    const dx = px - s.hx;
    const dy = py - s.hy;
    const a = dx * s.ux + dy * s.uy;
    const b = dx * s.nx + dy * s.ny;
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  if (a1 <= EPS || b1 <= EPS) return false;
  const ca = Math.max(a0, 0);
  const cb = Math.max(b0, 0);
  return ca * ca + cb * cb < s.r * s.r - EPS;
}

/** Axis-aligned bounding square of an inward swing sector. */
function sectorBox(s: Sector): Rect {
  const x2 = s.hx + (s.ux + s.nx) * s.r;
  const y2 = s.hy + (s.uy + s.ny) * s.r;
  return { x: Math.min(s.hx, x2), y: Math.min(s.hy, y2), w: Math.abs(x2 - s.hx), l: Math.abs(y2 - s.hy) };
}

/** Top-left-most free spot for a w×l footprint (tries both orientations). */
function findSpot(roomW: number, roomL: number, others: Rect[], w: number, l: number): Rect | null {
  let best: Rect | null = null;
  const orients: Array<[number, number]> = Math.abs(w - l) < EPS ? [[w, l]] : [[w, l], [l, w]];
  const xs = [0, ...others.map((o) => o.x + o.w + GAP)].sort((a, b) => a - b);
  const ys = [0, ...others.map((o) => o.y + o.l + GAP)].sort((a, b) => a - b);
  for (const [ow, ol] of orients) {
    for (const y of ys) {
      if (y + ol > roomL + EPS) continue;
      for (const x of xs) {
        if (x + ow > roomW + EPS) continue;
        const cand: Rect = { x, y, w: ow, l: ol };
        if (others.some((o) => rectsOverlap(cand, o))) continue;
        if (!best || y < best.y - EPS || (Math.abs(y - best.y) <= EPS && x < best.x)) best = cand;
        break;
      }
    }
  }
  return best;
}

/* ------------------------------ small inputs ------------------------------ */

function NumField({
  value,
  onChange,
  label,
  allowZero = false,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  allowZero?: boolean;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      aria-label={label}
      placeholder="0"
      value={value === 0 && !allowZero ? "" : value}
      onChange={(e) => {
        const v = parseFloat(e.target.value);
        onChange(Number.isFinite(v) && v >= 0 ? v : 0);
      }}
      className="tabular w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base md:text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
    />
  );
}

const selectCls =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base md:text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30";
const btnCls =
  "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium md:text-sm text-slate-800 hover:border-teal-700 disabled:opacity-40";

/* -------------------------------- component ------------------------------- */

export default function RoomSpaceCalculator() {
  const [state, setState] = useState<CalcState>(defaultRoomState);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sel, setSel] = useState<{ kind: SelKind; id: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [showZone, setShowZone] = useState(true);
  const [tab, setTab] = useState<Tab>("furniture");
  const [kbOpen, setKbOpen] = useState(false);
  const [canvasBig, setCanvasBig] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ kind: "item" | "obstacle" | "door"; id: string; dx: number; dy: number } | null>(null);

  const [custom, setCustom] = useState({ label: "Custom Item", w: 0, l: 0 });
  const [doorForm, setDoorForm] = useState({
    wall: "bottom" as Wall,
    offset: 1,
    width: 3,
    swing: "in" as "in" | "out",
    hinge: "start" as "start" | "end",
  });
  const [obsForm, setObsForm] = useState({
    kind: "pillar" as ObsKind,
    label: "Pillar",
    w: 1,
    d: 1,
    place: "coords" as "coords" | Wall,
    x: 0,
    y: 0,
    offset: 0,
  });

  useEffect(() => {
    const loaded = loadState<RoomState>(STORAGE_KEY, parseRoomState);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load saved state after hydration (SSR-safe)
    if (loaded) setState(loaded);
    setReady(true);
  }, []);

  // When the phone keyboard opens, unpin the canvas so the focused input is never hidden behind it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setKbOpen(vv.height < window.innerHeight - 150);
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage may be unavailable */
    }
  }, [ready, state]);

  const { u, rw, rl, items, obstacles, doors } = state;
  const RW = toMeters(rw, u);
  const RL = toMeters(rl, u);
  const roomValid = RW > 0 && RL > 0;
  const unitArea = u === "ft" ? "sq ft" : "m²";
  const areaFromM2 = (m2: number) => (u === "ft" ? m2 / (FT * FT) : m2);

  const geoms = useMemo(
    () => (roomValid ? doors.map((d) => ({ door: d, g: doorGeom(d, RW, RL) })) : []),
    [doors, RW, RL, roomValid]
  );
  const inwardSectors = useMemo(() => geoms.filter((x) => x.door.swing === "in").map((x) => x.g.sector), [geoms]);

  /* Per-item warnings: outside walls, structure overlap, door swing, item overlap. */
  const warnings = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const it of items) {
      const reasons: string[] = [];
      const r = itemRect(it);
      if (it.x < -EPS || it.y < -EPS || it.x + it.w > RW + EPS || it.y + it.l > RL + EPS) {
        reasons.push("Goes outside the room walls");
      }
      for (const o of obstacles) {
        if (blocksFloor(o) && rectsOverlap(r, obsRect(o))) reasons.push(`Overlaps ${o.label}`);
      }
      if (inwardSectors.some((s) => sectorHitsRect(s, r))) reasons.push("Blocks an inward door swing");
      for (const o of items) {
        if (o.id !== it.id && rectsOverlap(r, itemRect(o))) {
          reasons.push(`Overlaps ${o.label}`);
          break;
        }
      }
      if (reasons.length) map.set(it.id, reasons);
    }
    return map;
  }, [items, obstacles, inwardSectors, RW, RL]);

  /* Grid analysis: blocked / furniture / free area + largest free rectangle. */
  const analysis = useMemo(() => {
    if (!roomValid) return null;
    const cs = Math.max(0.05, Math.max(RW, RL) / 200);
    const nx = Math.max(1, Math.round(RW / cs));
    const ny = Math.max(1, Math.round(RL / cs));
    const cw = RW / nx;
    const ch = RL / ny;
    const blockers = obstacles.filter(blocksFloor);
    const free = new Uint8Array(nx * ny);
    let blocked = 0;
    let furniture = 0;
    let freeCount = 0;
    for (let iy = 0; iy < ny; iy++) {
      const py = (iy + 0.5) * ch;
      for (let ix = 0; ix < nx; ix++) {
        const px = (ix + 0.5) * cw;
        const isBlocked =
          blockers.some((o) => px >= o.x && px < o.x + o.w && py >= o.y && py < o.y + o.d) ||
          inwardSectors.some((s) => pointInSector(s, px, py));
        if (isBlocked) {
          blocked++;
          continue;
        }
        if (items.some((it) => px >= it.x && px < it.x + it.w && py >= it.y && py < it.y + it.l)) {
          furniture++;
          continue;
        }
        free[iy * nx + ix] = 1;
        freeCount++;
      }
    }
    // Largest empty axis-aligned rectangle (histogram method).
    const heights = new Int32Array(nx);
    let best = { area: 0, w: 0, h: 0, x: 0, y: 0 };
    const stack: number[] = [];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) heights[ix] = free[iy * nx + ix] ? heights[ix] + 1 : 0;
      stack.length = 0;
      for (let ix = 0; ix <= nx; ix++) {
        const h = ix === nx ? 0 : heights[ix];
        while (stack.length && heights[stack[stack.length - 1]] >= h) {
          const top = stack.pop() as number;
          const height = heights[top];
          const left = stack.length ? stack[stack.length - 1] + 1 : 0;
          const width = ix - left;
          if (width * height > best.area) best = { area: width * height, w: width, h: height, x: left, y: iy - height + 1 };
        }
        stack.push(ix);
      }
    }
    const total = nx * ny;
    return {
      blockedPct: (blocked / total) * 100,
      furniturePct: (furniture / total) * 100,
      freePct: (freeCount / total) * 100,
      zone: best.area > 0 ? { x: best.x * cw, y: best.y * ch, w: best.w * cw, l: best.h * ch } : null,
    };
  }, [items, obstacles, inwardSectors, RW, RL, roomValid]);

  const roomAreaM2 = roomValid ? RW * RL : 0;
  const patch = (fn: (s: CalcState) => CalcState) => setState(fn);

  /* ------------------------------ unit handling ----------------------------- */

  const switchUnit = (to: Unit) => {
    if (to === u) return;
    const conv = (v: number) => round(fromMeters(toMeters(v, u), to), 2);
    setState((s) => ({ ...s, u: to, rw: conv(s.rw), rl: conv(s.rl) }));
    setCustom((c) => ({ ...c, w: conv(c.w), l: conv(c.l) }));
    setDoorForm((f) => ({ ...f, offset: conv(f.offset), width: conv(f.width) }));
    setObsForm((f) => ({ ...f, w: conv(f.w), d: conv(f.d), x: conv(f.x), y: conv(f.y), offset: conv(f.offset) }));
  };

  /* --------------------------------- adding --------------------------------- */

  const blockerRects = (): Rect[] => [
    ...obstacles.filter(blocksFloor).map(obsRect),
    ...inwardSectors.map(sectorBox),
  ];

  const addItem = (label: string, w: number, l: number) => {
    if (!roomValid) return setNotice("Enter the room width and length first.");
    if (!(w > 0) || !(l > 0)) return setNotice("Enter a width and length for the custom item.");
    const spot = findSpot(RW, RL, [...items.map(itemRect), ...blockerRects()], w, l);
    if (!spot) return setNotice(`${label} does not fit in the free floor space. Remove something or enlarge the room.`);
    const id = makeId();
    setNotice("");
    patch((s) => ({
      ...s,
      items: [...s.items, { id, label, w: spot.w, l: spot.l, x: spot.x, y: spot.y, hue: (s.items.length * 47 + 160) % 360 }],
    }));
    setSel({ kind: "item", id });
  };

  const autoArrange = () => {
    if (!roomValid) return;
    const blockers = blockerRects();
    const sorted = [...items].sort((a, b) => b.w * b.l - a.w * a.l);
    const placed: Item[] = [];
    let failed = 0;
    for (const it of sorted) {
      const spot = findSpot(RW, RL, [...placed.map(itemRect), ...blockers], it.w, it.l);
      if (spot) placed.push({ ...it, x: spot.x, y: spot.y, w: spot.w, l: spot.l });
      else {
        failed++;
        placed.push({ ...it, x: 0, y: 0 });
      }
    }
    setNotice(failed ? `${failed} item(s) do not fit and were left at the top-left corner.` : "");
    patch((s) => ({ ...s, items: placed }));
  };

  const addDoor = () => {
    if (!roomValid) return setNotice("Enter the room width and length first.");
    const width = toMeters(doorForm.width, u);
    if (!(width > 0)) return setNotice("Enter a door width.");
    const len = wallLength(doorForm.wall, RW, RL);
    if (width > len) return setNotice("That door is wider than the wall.");
    const offset = (len - width) / 2;
    const id = makeId();
    setNotice("");
    patch((s) => ({
      ...s,
      doors: [...s.doors, { id, wall: doorForm.wall, offset, width, swing: doorForm.swing, hinge: doorForm.hinge }],
    }));
    setSel({ kind: "door", id });
  };

  const addObstacle = () => {
    if (!roomValid) return setNotice("Set the room size first (Room Size tab).");
    const w0 = toMeters(obsForm.w, u);
    const d0 = toMeters(obsForm.d, u);
    if (!(w0 > 0) || !(d0 > 0)) return setNotice("Enter a width and depth.");
    const others: Rect[] = [...obstacles.filter(blocksFloor).map(obsRect), ...inwardSectors.map(sectorBox)];
    let w = w0;
    let d = d0;
    let x = 0;
    let y = 0;
    if (obsForm.kind === "window") {
      x = Math.max(0, (RW - w) / 2);
    } else {
      const spot = findSpot(RW, RL, others, w0, d0);
      if (spot) {
        x = spot.x;
        y = spot.y;
        w = spot.w;
        d = spot.l;
      }
    }
    const id = makeId();
    setNotice("Added. Drag it into place on the plan.");
    patch((s) => ({
      ...s,
      obstacles: [
        ...s.obstacles,
        { id, kind: obsForm.kind, label: OBS_DEFAULTS[obsForm.kind].label, w, d, x: clamp(x, 0, RW - w), y: clamp(y, 0, RL - d) },
      ],
    }));
    setSel({ kind: "obstacle", id });
  };

  /* -------------------------------- movement -------------------------------- */

  const snap = u === "ft" ? FT / 4 : 0.05;
  const nudgeStep = u === "ft" ? FT / 6 : 0.05;

  const snapPos = (x: number, y: number, w: number, l: number) => {
    let sx = Math.round(x / snap) * snap;
    let sy = Math.round(y / snap) * snap;
    if (Math.abs(sx) < WALL_SNAP) sx = 0;
    if (Math.abs(sx + w - RW) < WALL_SNAP) sx = RW - w;
    if (Math.abs(sy) < WALL_SNAP) sy = 0;
    if (Math.abs(sy + l - RL) < WALL_SNAP) sy = RL - l;
    return { x: clamp(sx, 0, RW - w), y: clamp(sy, 0, RL - l) };
  };

  const moveEntity = (kind: "item" | "obstacle", id: string, x: number, y: number, snapIt: boolean) => {
    if (kind === "item") {
      patch((s) => ({
        ...s,
        items: s.items.map((it) => {
          if (it.id !== id) return it;
          const p = snapIt ? snapPos(x, y, it.w, it.l) : { x: clamp(x, 0, RW - it.w), y: clamp(y, 0, RL - it.l) };
          return { ...it, ...p };
        }),
      }));
    } else {
      patch((s) => ({
        ...s,
        obstacles: s.obstacles.map((o) => {
          if (o.id !== id) return o;
          const p = snapIt ? snapPos(x, y, o.w, o.d) : { x: clamp(x, 0, RW - o.w), y: clamp(y, 0, RL - o.d) };
          return { ...o, ...p };
        }),
      }));
    }
  };

  const moveDoor = (id: string, px: number, py: number) =>
    patch((s) => ({
      ...s,
      doors: s.doors.map((d) => {
        if (d.id !== id) return d;
        const horizontal = d.wall === "top" || d.wall === "bottom";
        const len = wallLength(d.wall, RW, RL);
        const raw = (horizontal ? px : py) - d.width / 2;
        return { ...d, offset: clamp(Math.round(raw / snap) * snap, 0, len - d.width) };
      }),
    }));

  const nudge = (dx: number, dy: number) => {
    if (!sel) return;
    if (sel.kind === "door") {
      const d = doors.find((x) => x.id === sel.id);
      if (!d) return;
      const horizontal = d.wall === "top" || d.wall === "bottom";
      const delta = (horizontal ? dx : dy) * nudgeStep;
      if (delta === 0) return;
      const len = wallLength(d.wall, RW, RL);
      patch((s) => ({
        ...s,
        doors: s.doors.map((x) => (x.id === d.id ? { ...x, offset: clamp(x.offset + delta, 0, len - x.width) } : x)),
      }));
      return;
    }
    const e = sel.kind === "item" ? items.find((x) => x.id === sel.id) : obstacles.find((x) => x.id === sel.id);
    if (e) moveEntity(sel.kind, sel.id, e.x + dx * nudgeStep, e.y + dy * nudgeStep, false);
  };

  const rotateSelected = (target: { kind: SelKind; id: string } | null = sel) => {
    if (!target) return;
    if (target.kind === "item") {
      patch((s) => ({
        ...s,
        items: s.items.map((it) =>
          it.id === target.id ? { ...it, w: it.l, l: it.w, x: clamp(it.x, 0, RW - it.l), y: clamp(it.y, 0, RL - it.w) } : it
        ),
      }));
    } else if (target.kind === "obstacle") {
      patch((s) => ({
        ...s,
        obstacles: s.obstacles.map((o) =>
          o.id === target.id ? { ...o, w: o.d, d: o.w, x: clamp(o.x, 0, RW - o.d), y: clamp(o.y, 0, RL - o.w) } : o
        ),
      }));
    } else {
      patch((s) => ({
        ...s,
        doors: s.doors.map((d) => (d.id === target.id ? { ...d, hinge: d.hinge === "start" ? "end" : "start" } : d)),
      }));
    }
  };

  const flipSwing = () => {
    if (sel?.kind !== "door") return;
    patch((s) => ({ ...s, doors: s.doors.map((d) => (d.id === sel.id ? { ...d, swing: d.swing === "in" ? "out" : "in" } : d)) }));
  };

  const removeSelected = (target = sel) => {
    if (!target) return;
    patch((s) => ({
      ...s,
      items: target.kind === "item" ? s.items.filter((x) => x.id !== target.id) : s.items,
      obstacles: target.kind === "obstacle" ? s.obstacles.filter((x) => x.id !== target.id) : s.obstacles,
      doors: target.kind === "door" ? s.doors.filter((x) => x.id !== target.id) : s.doors,
    }));
    if (sel && sel.id === target.id) setSel(null);
  };

  const svgPoint = (e: React.PointerEvent): { x: number; y: number } | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const startDrag = (e: React.PointerEvent, kind: "item" | "obstacle" | "door", id: string, x: number, y: number) => {
    e.stopPropagation();
    setSel({ kind, id });
    const p = svgPoint(e);
    if (p) dragRef.current = { kind, id, dx: p.x - x, dy: p.y - y };
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onEntityKey = (e: React.KeyboardEvent, kind: SelKind, id: string) => {
    setSel({ kind, id });
    const map: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (map[e.key]) {
      // nudge reads `sel`, which may be stale in this tick, so act on the target directly.
      const [dx, dy] = map[e.key];
      if (kind === "door") {
        const d = doors.find((x) => x.id === id);
        if (d) {
          const horizontal = d.wall === "top" || d.wall === "bottom";
          const delta = (horizontal ? dx : dy) * nudgeStep;
          const len = wallLength(d.wall, RW, RL);
          if (delta !== 0) patch((s) => ({ ...s, doors: s.doors.map((x) => (x.id === id ? { ...x, offset: clamp(x.offset + delta, 0, len - x.width) } : x)) }));
        }
      } else {
        const ent = kind === "item" ? items.find((x) => x.id === id) : obstacles.find((x) => x.id === id);
        if (ent) moveEntity(kind, id, ent.x + dx * nudgeStep, ent.y + dy * nudgeStep, false);
      }
      e.preventDefault();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      removeSelected({ kind, id });
      e.preventDefault();
    } else if (e.key.toLowerCase() === "r") {
      rotateSelected({ kind, id });
      e.preventDefault();
    }
  };

  const downloadImage = async () => {
    const svg = svgRef.current;
    if (!svg || !roomValid) return;
    try {
      const [, , vw, vh] = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
      if (!(vw > 0) || !(vh > 0)) return;
      const W = 1600;
      const H = Math.round((W * vh) / vw);
      const clone = svg.cloneNode(true) as SVGSVGElement;
      clone.removeAttribute("class");
      // drop the selection highlight so the exported image is clean
      clone.querySelectorAll("[stroke-dasharray]").forEach((n) => {
        if (n.getAttribute("stroke") === "#0f172a") n.removeAttribute("stroke-dasharray");
      });
      clone.removeAttribute("style");
      clone.querySelectorAll("[tabindex]").forEach((n) => n.removeAttribute("tabindex"));
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(W));
      clone.setAttribute("height", String(H));
      clone.setAttribute("font-family", "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif");
      const [vx, vy] = (svg.getAttribute("viewBox") || "0 0").split(/\s+/).map(Number);
      const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bg.setAttribute("x", String(vx));
      bg.setAttribute("y", String(vy));
      bg.setAttribute("width", String(vw));
      bg.setAttribute("height", String(vh));
      bg.setAttribute("fill", "#ffffff");
      clone.insertBefore(bg, clone.firstChild);
      const xml = new XMLSerializer().serializeToString(clone);
      const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("render"));
        img.src = url;
      });
      const cap = 96;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H + cap;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, cap, W, H);
      URL.revokeObjectURL(url);
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 34px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
      ctx.fillText(`Room plan ${fmt(rw)} × ${fmt(rl)} ${u}`, 40, 46);
      ctx.fillStyle = "#475569";
      ctx.font = "26px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
      const zone = analysis?.zone
        ? ` · Clear zone ${fmt(fromMeters(analysis.zone.w, u), 1)} × ${fmt(fromMeters(analysis.zone.l, u), 1)} ${u}`
        : "";
      ctx.fillText(`Free floor ${(analysis?.freePct ?? 0).toFixed(0)}%${zone} · aviore.space`, 40, 82);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const href = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.download = `room-plan-${fmt(rw)}x${fmt(rl)}${u}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(href), 3000);
      }, "image/png");
    } catch {
      setNotice("Could not create the image. Try Print instead.");
    }
  };

  const copyLink = async () => {
    try {
      const { url, tooLong } = buildShareUrl(state);
      if (tooLong) {
        setNotice("This project is too large for a share link. Use Print / Save PDF instead.");
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        window.prompt("Copy this link:", url);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      /* ignore */
    }
  };

  /* -------------------------------- rendering ------------------------------- */

  const big = Math.max(RW, RL, 1);
  const fs = big / 42;
  const maxOut = Math.max(0, ...geoms.filter((x) => x.door.swing === "out").map((x) => x.g.width));
  const dimOff = maxOut + fs * 2.2;
  const margin = dimOff + fs * 2.2;
  const gridStep = u === "ft" ? FT : 1;
  const dimColor = "#0369a1";

  const selectedItem = sel?.kind === "item" ? items.find((x) => x.id === sel.id) : undefined;
  const selectedObs = sel?.kind === "obstacle" ? obstacles.find((x) => x.id === sel.id) : undefined;
  const selectedDoor = sel?.kind === "door" ? doors.find((x) => x.id === sel.id) : undefined;
  const selName = selectedItem?.label ?? selectedObs?.label ?? (selectedDoor ? `${WALL_LABEL[selectedDoor.wall]} door` : "");

  const warnCount = warnings.size;

  const cards = [
    { label: "Total Room Area", value: `${fmt(areaFromM2(roomAreaM2), 1)} ${unitArea}`, sub: "100%" },
    {
      label: "Obstacles + Door Swing",
      value: `${fmt(areaFromM2((roomAreaM2 * (analysis?.blockedPct ?? 0)) / 100), 1)} ${unitArea}`,
      sub: `${(analysis?.blockedPct ?? 0).toFixed(1)}%`,
    },
    {
      label: "Furniture",
      value: `${fmt(areaFromM2((roomAreaM2 * (analysis?.furniturePct ?? 0)) / 100), 1)} ${unitArea}`,
      sub: `${(analysis?.furniturePct ?? 0).toFixed(1)}%`,
    },
    {
      label: "Remaining Free Floor",
      value: `${fmt(areaFromM2((roomAreaM2 * (analysis?.freePct ?? 0)) / 100), 1)} ${unitArea}`,
      sub: `${(analysis?.freePct ?? 0).toFixed(1)}%`,
    },
    {
      label: "Largest Free Zone",
      value: analysis?.zone ? `${fmt(fromMeters(analysis.zone.w, u), 1)} × ${fmt(fromMeters(analysis.zone.l, u), 1)} ${u}` : "—",
      sub: "unobstructed rectangle",
    },
  ];

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "furniture", label: "Furniture" },
    { id: "structure", label: "Doors" },
    { id: "room", label: "Room" },
    { id: "list", label: "List" },
  ];
  const pillCls =
    "min-h-[38px] rounded-full border px-3 text-xs font-medium";
  const pillOn = "border-teal-700 bg-teal-700 text-white";
  const pillOff = "border-slate-300 bg-white text-slate-700 hover:border-teal-700";

  return (
    <section
      aria-label="Room and storage space planner"
      className="lg:grid lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-6"
    >
      {/* ===== Pinned canvas (top on phones, right column on desktop) ===== */}
      <div className={`planner-sticky ${kbOpen ? "" : "sticky"} top-12 z-20 -mx-4 bg-slate-50 px-4 pb-2 pt-1 lg:order-2 lg:top-[4.5rem] lg:mx-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:pt-0`}>
        <div className="no-print mb-1.5 flex items-center gap-x-3 gap-y-1 overflow-hidden whitespace-nowrap text-xs font-semibold text-slate-800" aria-live="polite">
          <span>Free <span className="tabular text-teal-800">{(analysis?.freePct ?? 0).toFixed(0)}%</span></span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span className="min-w-0 truncate">
            Clear zone{" "}
            <span className="tabular text-teal-800">
              {analysis?.zone ? `${fmt(fromMeters(analysis.zone.w, u), 1)} × ${fmt(fromMeters(analysis.zone.l, u), 1)} ${u}` : "—"}
            </span>
          </span>
          {warnCount > 0 && (
            <span className="ml-auto shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-white">⚠ {warnCount}</span>
          )}
        </div>
        <div className={`planner-canvas print-card relative ${canvasBig ? "h-[56vh]" : "h-[34vh]"} min-h-[200px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:h-[calc(100vh-10rem)] lg:min-h-[420px]`}>
          {roomValid ? (
            <>
          <svg
            ref={svgRef}
            viewBox={`${-margin} ${-margin} ${RW + margin * 2} ${RL + margin * 2}`}
            role="img"
            aria-label={`Floor plan ${fmt(rw)} by ${fmt(rl)} ${u} with ${items.length} furniture items, ${obstacles.length} obstacles and ${doors.length} doors`}
            className="h-full w-full touch-none select-none"
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              const p = svgPoint(e);
              if (!p) return;
              if (d.kind === "door") moveDoor(d.id, p.x, p.y);
              else moveEntity(d.kind, d.id, p.x - d.dx, p.y - d.dy, true);
            }}
            onPointerUp={() => { dragRef.current = null; }}
            onPointerCancel={() => { dragRef.current = null; }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) setSel(null);
            }}
          >
            <defs>
              <pattern id="arch-hatch" width={fs * 0.7} height={fs * 0.7} patternUnits="userSpaceOnUse">
                <rect width={fs * 0.7} height={fs * 0.7} fill="#cbd5e1" />
                <path d={`M0 0 L${fs * 0.7} ${fs * 0.7} M${fs * 0.7} 0 L0 ${fs * 0.7}`} stroke="#0f172a" strokeWidth={fs * 0.09} />
              </pattern>
              <pattern id="win-hatch" width={fs * 0.5} height={fs * 0.5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={fs * 0.5} height={fs * 0.5} fill="#e0f2fe" />
                <line x1={0} y1={0} x2={0} y2={fs * 0.5} stroke="#0369a1" strokeWidth={fs * 0.1} />
              </pattern>
            </defs>

            {/* CAD outer dimensions */}
            <g stroke={dimColor} fill={dimColor} strokeWidth={fs * 0.09}>
              <line x1={0} y1={-fs * 0.4} x2={0} y2={-dimOff - fs * 0.6} />
              <line x1={RW} y1={-fs * 0.4} x2={RW} y2={-dimOff - fs * 0.6} />
              <line x1={0} y1={-dimOff} x2={RW} y2={-dimOff} />
              <polygon stroke="none" points={`0,${-dimOff} ${fs * 0.9},${-dimOff - fs * 0.3} ${fs * 0.9},${-dimOff + fs * 0.3}`} />
              <polygon stroke="none" points={`${RW},${-dimOff} ${RW - fs * 0.9},${-dimOff - fs * 0.3} ${RW - fs * 0.9},${-dimOff + fs * 0.3}`} />
              <text x={RW / 2} y={-dimOff - fs * 0.45} textAnchor="middle" fontSize={fs * 1.1} fontWeight={600} stroke="none">
                {fmt(rw)} {u}
              </text>
              <line x1={-fs * 0.4} y1={0} x2={-dimOff - fs * 0.6} y2={0} />
              <line x1={-fs * 0.4} y1={RL} x2={-dimOff - fs * 0.6} y2={RL} />
              <line x1={-dimOff} y1={0} x2={-dimOff} y2={RL} />
              <polygon stroke="none" points={`${-dimOff},0 ${-dimOff - fs * 0.3},${fs * 0.9} ${-dimOff + fs * 0.3},${fs * 0.9}`} />
              <polygon stroke="none" points={`${-dimOff},${RL} ${-dimOff - fs * 0.3},${RL - fs * 0.9} ${-dimOff + fs * 0.3},${RL - fs * 0.9}`} />
              <text transform={`translate(${-dimOff - fs * 0.45} ${RL / 2}) rotate(-90)`} textAnchor="middle" fontSize={fs * 1.1} fontWeight={600} stroke="none">
                {fmt(rl)} {u}
              </text>
            </g>

            {/* Floor + grid */}
            <rect x={0} y={0} width={RW} height={RL} fill="#ffffff" />
            {Array.from({ length: Math.floor(RW / gridStep) }, (_, i) => (
              <line key={`gx${i}`} x1={(i + 1) * gridStep} y1={0} x2={(i + 1) * gridStep} y2={RL} stroke="#e2e8f0" strokeWidth={fs * 0.05} />
            ))}
            {Array.from({ length: Math.floor(RL / gridStep) }, (_, i) => (
              <line key={`gy${i}`} x1={0} y1={(i + 1) * gridStep} x2={RW} y2={(i + 1) * gridStep} stroke="#e2e8f0" strokeWidth={fs * 0.05} />
            ))}

            {/* Largest free zone */}
            {showZone && analysis?.zone && (
              <g>
                <rect
                  x={analysis.zone.x}
                  y={analysis.zone.y}
                  width={analysis.zone.w}
                  height={analysis.zone.l}
                  fill="#10b981"
                  fillOpacity={0.1}
                  stroke="#059669"
                  strokeWidth={fs * 0.12}
                  strokeDasharray={`${fs * 0.6} ${fs * 0.4}`}
                />
                {analysis.zone.w > fs * 8 && analysis.zone.l > fs * 2.2 && (
                  <text x={analysis.zone.x + analysis.zone.w / 2} y={analysis.zone.y + analysis.zone.l / 2 + fs * 0.35} textAnchor="middle" fontSize={fs * 0.95} fontWeight={600} fill="#065f46" pointerEvents="none">
                    Free: {fmt(fromMeters(analysis.zone.w, u), 1)} × {fmt(fromMeters(analysis.zone.l, u), 1)} {u}
                  </text>
                )}
              </g>
            )}

            {/* Inward / outward door swing clearance */}
            {geoms.map(({ door, g }) => {
              const cross = g.ux * g.ny - g.uy * g.nx;
              const sweep = cross > 0 ? 1 : 0;
              const inward = door.swing === "in";
              return (
                <path
                  key={`swing-${door.id}`}
                  d={`M ${g.hx} ${g.hy} L ${g.tx} ${g.ty} A ${g.width} ${g.width} 0 0 ${sweep} ${g.ox} ${g.oy} Z`}
                  fill={inward ? "#f59e0b" : "#94a3b8"}
                  fillOpacity={inward ? 0.22 : 0.12}
                  stroke={inward ? "#b45309" : "#64748b"}
                  strokeWidth={fs * 0.08}
                  strokeDasharray={`${fs * 0.4} ${fs * 0.3}`}
                />
              );
            })}

            {/* Obstacles */}
            {obstacles.map((o) => {
              const isSel = sel?.kind === "obstacle" && sel.id === o.id;
              const isWin = o.kind === "window";
              const fits = o.w > fs * 3.2 && o.d > fs * 1.4;
              return (
                <g
                  key={o.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${o.label}, ${fmt(fromMeters(o.w, u), 1)} by ${fmt(fromMeters(o.d, u), 1)} ${u}`}
                  style={{ cursor: "grab", outline: "none" }}
                  onPointerDown={(e) => startDrag(e, "obstacle", o.id, o.x, o.y)}
                  onFocus={() => setSel({ kind: "obstacle", id: o.id })}
                  onKeyDown={(e) => onEntityKey(e, "obstacle", o.id)}
                >
                  <rect
                    x={o.x}
                    y={o.y}
                    width={o.w}
                    height={o.d}
                    fill={isWin ? "url(#win-hatch)" : "url(#arch-hatch)"}
                    stroke={isSel ? "#dc2626" : isWin ? "#0369a1" : "#0f172a"}
                    strokeWidth={isSel ? fs * 0.22 : fs * 0.14}
                  />
                  {fits && (
                    <g pointerEvents="none">
                      <rect x={o.x + o.w / 2 - Math.min(o.w, o.label.length * fs * 0.6 + fs) / 2} y={o.y + o.d / 2 - fs * 0.75} width={Math.min(o.w, o.label.length * fs * 0.6 + fs)} height={fs * 1.5} rx={fs * 0.2} fill="#fff" fillOpacity={0.85} />
                      <text x={o.x + o.w / 2} y={o.y + o.d / 2 + fs * 0.35} textAnchor="middle" fontSize={fs * 0.9} fontWeight={600} fill="#0f172a">
                        {o.label.length * fs * 0.58 <= o.w - fs * 0.8 ? o.label : ""}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Walls + door openings + leaves */}
            <rect x={0} y={0} width={RW} height={RL} fill="none" stroke="#0f172a" strokeWidth={fs * 0.32} />
            {geoms.map(({ door, g }) => {
              const isSel = sel?.kind === "door" && sel.id === door.id;
              return (
                <g
                  key={`door-${door.id}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${WALL_LABEL[door.wall]} wall door, ${fmt(fromMeters(g.width, u), 1)} ${u}, swings ${door.swing === "in" ? "inward" : "outward"}`}
                  style={{ cursor: "grab", outline: "none" }}
                  onPointerDown={(e) => startDrag(e, "door", door.id, 0, 0)}
                  onFocus={() => setSel({ kind: "door", id: door.id })}
                  onKeyDown={(e) => onEntityKey(e, "door", door.id)}
                >
                  <line x1={g.sx} y1={g.sy} x2={g.ex} y2={g.ey} stroke="#ffffff" strokeWidth={fs * 0.5} />
                  <line x1={g.sx} y1={g.sy} x2={g.ex} y2={g.ey} stroke={isSel ? "#dc2626" : "#b45309"} strokeWidth={fs * 0.08} strokeDasharray={`${fs * 0.25} ${fs * 0.25}`} />
                  <line x1={g.hx} y1={g.hy} x2={g.ox} y2={g.oy} stroke={isSel ? "#dc2626" : "#92400e"} strokeWidth={fs * 0.3} strokeLinecap="round" />
                  <circle cx={g.hx} cy={g.hy} r={fs * 0.28} fill="#92400e" />
                  {/* Wide invisible hit areas so doors are easy to grab with a finger */}
                  <line x1={g.sx} y1={g.sy} x2={g.ex} y2={g.ey} stroke="#000" strokeOpacity={0} strokeWidth={fs * 2.4} />
                  <line x1={g.hx} y1={g.hy} x2={g.ox} y2={g.oy} stroke="#000" strokeOpacity={0} strokeWidth={fs * 1.8} />
                </g>
              );
            })}

            {/* Furniture */}
            {items.map((it) => {
              const reasons = warnings.get(it.id);
              const bad = !!reasons;
              const isSel = sel?.kind === "item" && sel.id === it.id;
              const dims = `${fmt(fromMeters(it.w, u), 1)}×${fmt(fromMeters(it.l, u), 1)}`;
              const maxChars = Math.floor((it.w - fs * 0.4) / (fs * 0.56));
              const label = it.label.length <= maxChars ? it.label : maxChars >= 3 ? it.label.slice(0, maxChars - 1) + "…" : "";
              return (
                <g
                  key={it.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${it.label}, ${dims} ${u}.${bad ? ` Warning: ${Array.from(new Set(reasons)).join(", ")}.` : ""} Arrow keys move, R rotates, Delete removes.`}
                  style={{ cursor: "grab", outline: "none" }}
                  onPointerDown={(e) => startDrag(e, "item", it.id, it.x, it.y)}
                  onFocus={() => setSel({ kind: "item", id: it.id })}
                  onKeyDown={(e) => onEntityKey(e, "item", it.id)}
                >
                  <rect
                    x={it.x}
                    y={it.y}
                    width={it.w}
                    height={it.l}
                    rx={fs * 0.15}
                    fill={bad ? "hsl(0 85% 88%)" : `hsl(${it.hue} 65% 82%)`}
                    fillOpacity={0.93}
                    stroke={bad ? "#dc2626" : isSel ? "#0f172a" : `hsl(${it.hue} 40% 35%)`}
                    strokeWidth={isSel || bad ? fs * 0.22 : fs * 0.1}
                    strokeDasharray={isSel ? `${fs * 0.5} ${fs * 0.3}` : undefined}
                  />
                  {label && it.l >= fs * 1.8 && (
                    <text x={it.x + it.w / 2} y={it.y + it.l / 2 - (it.l >= fs * 3 ? fs * 0.1 : -fs * 0.35)} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#0f172a" pointerEvents="none">
                      {label}
                    </text>
                  )}
                  {label && it.l >= fs * 3 && dims.length <= maxChars && (
                    <text x={it.x + it.w / 2} y={it.y + it.l / 2 + fs * 1.1} textAnchor="middle" fontSize={fs * 0.85} fill="#1e293b" pointerEvents="none">
                      {dims}
                    </text>
                  )}
                  {bad && (
                    <g>
                      <title>{Array.from(new Set(reasons)).join("; ")}</title>
                      <circle cx={it.x + it.w - fs * 0.2} cy={it.y + fs * 0.2} r={fs * 0.85} fill="#dc2626" stroke="#fff" strokeWidth={fs * 0.12} />
                      <text x={it.x + it.w - fs * 0.2} y={it.y + fs * 0.2 + fs * 0.4} textAnchor="middle" fontSize={fs * 1.15} fontWeight={800} fill="#fff" pointerEvents="none">!</text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
              <div className="no-print absolute bottom-2 right-2 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setCanvasBig((v) => !v)}
                  aria-label={canvasBig ? "Make the plan smaller" : "Make the plan bigger"}
                  aria-pressed={canvasBig}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow ring-1 ring-black/10 backdrop-blur hover:bg-white lg:hidden"
                >
                  {canvasBig ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  onClick={downloadImage}
                  aria-label="Download plan as image"
                  className="inline-flex h-10 min-w-[40px] items-center justify-center gap-1.5 rounded-full bg-white/90 px-2.5 text-xs font-semibold text-slate-800 shadow ring-1 ring-black/10 backdrop-blur hover:bg-white lg:px-3"
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> <span className="hidden lg:inline">Download image</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-500">
              Open the Room Size tab and enter a width and length to start planning.
            </div>
          )}
        </div>

        {/* Selection action bar */}
        <div
          className="no-print mt-1.5 flex h-12 items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white px-1.5 shadow-sm"
          role="toolbar"
          aria-label="Edit selected item"
          style={{ scrollbarWidth: "none" }}
        >
          {sel ? (
            <>
              <span className="hidden max-w-[7rem] shrink-0 truncate px-1 text-xs font-semibold text-slate-700 sm:inline">{selName}</span>
              <button type="button" onClick={() => rotateSelected()} aria-label={sel.kind === "door" ? "Flip hinge" : "Rotate 90 degrees"} className="inline-flex h-10 min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-2.5 text-xs font-semibold md:text-sm text-white hover:bg-teal-800 min-[420px]:px-3">
                <RotateCw className="h-5 w-5" aria-hidden="true" /> <span className="hidden min-[420px]:inline">{sel.kind === "door" ? "Hinge" : "Rotate 90°"}</span>
              </button>
              <button type="button" onClick={() => nudge(-1, 0)} aria-label="Nudge left" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white hover:border-teal-700"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" onClick={() => nudge(0, -1)} aria-label="Nudge up" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white hover:border-teal-700"><ArrowUp className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" onClick={() => nudge(0, 1)} aria-label="Nudge down" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white hover:border-teal-700"><ArrowDown className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" onClick={() => nudge(1, 0)} aria-label="Nudge right" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white hover:border-teal-700"><ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
              {sel.kind === "door" && (
                <button type="button" onClick={flipSwing} className="inline-flex h-11 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold md:text-sm text-slate-800 hover:border-teal-700">
                  Swing {selectedDoor?.swing === "in" ? "→ Out" : "→ In"}
                </button>
              )}
              <button type="button" onClick={() => removeSelected()} aria-label="Delete selected" className="ml-auto inline-flex h-10 min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 text-xs font-semibold md:text-sm text-rose-700 hover:bg-rose-50 min-[420px]:px-3">
                <Trash2 className="h-5 w-5" aria-hidden="true" /> <span className="hidden min-[420px]:inline">Delete</span>
              </button>
            </>
          ) : (
            <span className="px-2 text-sm text-slate-500">Tap an item, door or pillar to edit it</span>
          )}
        </div>
      </div>

      {/* Print summary */}
      <div className="print-only mb-2">
        <h2 className="text-xl font-bold">Room &amp; Storage Layout — Aviore.space</h2>
        <p className="text-sm">
          {fmt(rw)} × {fmt(rl)} {u} · Furniture {(analysis?.furniturePct ?? 0).toFixed(1)}% · Free {(analysis?.freePct ?? 0).toFixed(1)}% · Largest free zone{" "}
          {analysis?.zone ? `${fmt(fromMeters(analysis.zone.w, u), 1)} × ${fmt(fromMeters(analysis.zone.l, u), 1)} ${u}` : "none"}
        </p>
      </div>

      {/* ===== Tabbed control dock ===== */}
      <div className="no-print mt-3 min-w-0 lg:order-1 lg:mt-0">
        <div role="tablist" aria-label="Planner controls" className="grid grid-cols-4 gap-0.5 rounded-lg bg-slate-200/70 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-label={t.id === "furniture" ? "Add furniture" : t.id === "structure" ? "Doors and pillars" : t.id === "room" ? "Room size" : "Placed list"}
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] rounded-lg px-1 text-xs font-semibold leading-tight sm:text-sm ${tab === t.id ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="mt-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
          {tab === "furniture" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    onClick={() => addItem(pr.label, pr.w, pr.l)}
                    className="flex min-h-[44px] flex-col items-start justify-center rounded-lg border border-slate-300 bg-white px-2.5 text-left text-xs font-semibold text-slate-800 hover:border-teal-700 hover:bg-teal-50"
                  >
                    <span>+ {pr.label}</span>
                    <span className="tabular text-xs font-normal text-slate-500">
                      {fmt(fromMeters(pr.w, u), 1)} × {fmt(fromMeters(pr.l, u), 1)} {u}
                    </span>
                  </button>
                ))}
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Custom item</h3>
                <input
                  type="text"
                  aria-label="Custom item name"
                  value={custom.label}
                  maxLength={40}
                  onChange={(e) => setCustom((c) => ({ ...c, label: e.target.value }))}
                  className={`${selectCls} mt-2`}
                />
                <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <NumField label="Custom item width" value={custom.w} onChange={(v) => setCustom((c) => ({ ...c, w: v }))} />
                  <NumField label="Custom item length" value={custom.l} onChange={(v) => setCustom((c) => ({ ...c, l: v }))} />
                  <button
                    type="button"
                    onClick={() => addItem(custom.label.trim() || "Custom Item", toMeters(custom.w, u), toMeters(custom.l, u))}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-semibold md:text-sm text-white hover:bg-teal-800"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> Add
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">Width × length in {u}.</p>
              </div>
            </div>
          )}

          {tab === "structure" && (
            <div className="space-y-5">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <DoorOpen className="h-4 w-4" aria-hidden="true" /> Doors
                </h3>
                <div className="mt-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Wall">
                  {(Object.keys(WALL_LABEL) as Wall[]).map((w) => (
                    <button key={w} type="button" role="radio" aria-checked={doorForm.wall === w} onClick={() => setDoorForm((f) => ({ ...f, wall: w }))} className={`${pillCls} px-1 ${doorForm.wall === w ? pillOn : pillOff}`}>
                      {WALL_LABEL[w]}
                    </button>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Swing direction">
                  {(["in", "out"] as const).map((sw) => (
                    <button key={sw} type="button" role="radio" aria-checked={doorForm.swing === sw} onClick={() => setDoorForm((f) => ({ ...f, swing: sw }))} className={`${pillCls} ${doorForm.swing === sw ? pillOn : pillOff}`}>
                      {sw === "in" ? "Swings Inward" : "Swings Outward"}
                    </button>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2">
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <span className="shrink-0 text-xs">Width ({u})</span>
                    <NumField label="Door width" value={doorForm.width} onChange={(v) => setDoorForm((f) => ({ ...f, width: v }))} />
                  </label>
                  <button type="button" onClick={addDoor} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-teal-700 px-4 text-xs font-semibold md:text-sm text-white hover:bg-teal-800">
                    <Plus className="h-4 w-4" aria-hidden="true" /> Add Door
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">Added at the wall centre. Drag it along the wall, or use the arrows.</p>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Add structure</h3>
                <div className="mt-2 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Structure type">
                  {(["pillar", "closet", "window"] as ObsKind[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={obsForm.kind === k}
                      onClick={() =>
                        setObsForm((f) => ({
                          ...f,
                          kind: k,
                          label: OBS_DEFAULTS[k].label,
                          w: round(fromMeters(OBS_DEFAULTS[k].w, u), 2),
                          d: round(fromMeters(OBS_DEFAULTS[k].d, u), 2),
                        }))
                      }
                      className={`${pillCls} px-1 ${obsForm.kind === k ? pillOn : pillOff}`}
                    >
                      {OBS_DEFAULTS[k].label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <NumField label="Structure width" value={obsForm.w} onChange={(v) => setObsForm((f) => ({ ...f, w: v }))} />
                  <NumField label="Structure depth" value={obsForm.d} onChange={(v) => setObsForm((f) => ({ ...f, d: v }))} />
                  <button type="button" onClick={addObstacle} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-teal-700 px-4 text-xs font-semibold md:text-sm text-white hover:bg-teal-800">
                    <Plus className="h-4 w-4" aria-hidden="true" /> Add
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">Width × depth in {u}. Pillars and closets block floor space; windows do not.</p>
              </div>
            </div>
          )}

          {tab === "room" && (
            <div className="space-y-4">
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <label className="block text-xs md:text-sm">
                  <span className="mb-1 block font-medium text-slate-700">Width ({u})</span>
                  <NumField label="Room width" value={rw} onChange={(v) => patch((s) => ({ ...s, rw: v }))} />
                </label>
                <label className="block text-xs md:text-sm">
                  <span className="mb-1 block font-medium text-slate-700">Length ({u})</span>
                  <NumField label="Room length" value={rl} onChange={(v) => patch((s) => ({ ...s, rl: v }))} />
                </label>
                <div role="group" aria-label="Units" className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-semibold md:text-sm">
                  {(["ft", "m"] as Unit[]).map((opt) => (
                    <button key={opt} type="button" aria-pressed={u === opt} onClick={() => switchUnit(opt)} className={`min-h-[40px] px-3 ${u === opt ? "bg-teal-700 text-white" : "bg-white text-slate-700"}`}>
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2" aria-live="polite">
                {cards.map((c) => (
                  <div key={c.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-xs text-slate-600">{c.label}</p>
                    <p className="tabular text-base font-bold text-slate-900">{c.value}</p>
                    <p className="tabular text-xs text-slate-500">{c.sub}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "list" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={autoArrange} className={btnCls}>
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" /> Auto-arrange
                </button>
                <button type="button" onClick={copyLink} className={btnCls}>
                  {copied ? <Check className="h-4 w-4 text-teal-700" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                  {copied ? "Copied" : "Share Link"}
                </button>
                <button type="button" onClick={downloadImage} className={btnCls}>
                  <Download className="h-4 w-4" aria-hidden="true" /> Image
                </button>
                <button type="button" onClick={() => window.print()} className={btnCls}>
                  <Printer className="h-4 w-4" aria-hidden="true" /> Print
                </button>
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium md:text-sm text-slate-800">
                  <input type="checkbox" checked={showZone} onChange={(e) => setShowZone(e.target.checked)} className="accent-emerald-600" />
                  Clear zone
                </label>
              </div>

              {warnCount > 0 && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                  <p className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    {warnCount} item{warnCount > 1 ? "s" : ""} need attention
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {items.filter((it) => warnings.has(it.id)).map((it) => (
                      <li key={it.id}>
                        <strong>{it.label}:</strong> {Array.from(new Set(warnings.get(it.id))).join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {([
                { title: "Furniture", kind: "item" as SelKind, rows: items.map((it) => ({ id: it.id, name: it.label, meta: `${fmt(fromMeters(it.w, u), 1)}×${fmt(fromMeters(it.l, u), 1)} ${u}`, warn: warnings.has(it.id) })) },
                { title: "Pillars, closets & windows", kind: "obstacle" as SelKind, rows: obstacles.map((o) => ({ id: o.id, name: o.label, meta: `${fmt(fromMeters(o.w, u), 1)}×${fmt(fromMeters(o.d, u), 1)} ${u}`, warn: false })) },
                { title: "Doors", kind: "door" as SelKind, rows: doors.map((d) => ({ id: d.id, name: `${WALL_LABEL[d.wall]} wall`, meta: `${fmt(fromMeters(d.width, u), 1)} ${u} · ${d.swing === "in" ? "inward" : "outward"}`, warn: false })) },
              ]).map((group) => (
                <div key={group.title}>
                  <h3 className="text-xs font-semibold md:text-sm text-slate-700">{group.title} ({group.rows.length})</h3>
                  {group.rows.length === 0 ? (
                    <p className="mt-1 text-sm text-slate-500">None yet.</p>
                  ) : (
                    <ul className="mt-1 divide-y divide-slate-100">
                      {group.rows.map((row) => (
                        <li key={row.id} className={`flex items-center justify-between gap-2 ${sel?.id === row.id ? "bg-teal-50/70" : ""}`}>
                          <button type="button" onClick={() => setSel({ kind: group.kind, id: row.id })} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm">
                            {row.warn && <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-label="Warning" />}
                            <span className="truncate font-medium">{row.name}</span>
                            <span className="tabular shrink-0 text-xs text-slate-500">{row.meta}</span>
                          </button>
                          <button type="button" onClick={() => removeSelected({ kind: group.kind, id: row.id })} aria-label={`Remove ${row.name}`} className="rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                            <Trash2 className="mx-auto h-4 w-4" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="no-print fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-md items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 shadow-lg md:bottom-4 md:left-4 md:right-auto md:mx-0"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message" className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md hover:bg-amber-100">
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )}
    </section>
  );
}
