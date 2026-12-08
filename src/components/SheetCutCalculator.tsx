"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Link2,
  Lock,
  Maximize2,
  PackageOpen,
  Plus,
  Printer,
  Scissors,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  makeId,
  optimizeSheets,
  round,
  NO_BANDING,
  type EdgeBanding,
  type PlacedSheet,
  type SheetPart,
} from "@/lib/cutOptimizer";
import {
  BottomModeBar,
  LiveStatsBar,
  QtyStepper,
  SheetSelector,
  ZoomFrame,
  ZoomToggle,
  ZoomableModal,
  type MobileView,
  type Zoom,
} from "./MobileTools";
import { buildShareUrl, loadState, parseSheetState, type SheetState } from "@/lib/safeState";

type Unit = "mm" | "in";

type CalcState = SheetState;

const STORAGE_KEY = "aviore:sheet-cut:v1";

const SHEET_PRESETS: Array<{ label: string; mm: [number, number]; in: [number, number] }> = [
  { label: "2440×1220 mm / 8×4 ft", mm: [2440, 1220], in: [96, 48] },
  { label: "2135×1220 mm / 7×4 ft", mm: [2135, 1220], in: [84, 48] },
  { label: "1830×1220 mm / 6×4 ft", mm: [1830, 1220], in: [72, 48] },
];

const SAMPLE_MM: Array<Omit<SheetPart, "id">> = [
  { label: "Side Panel", width: 720, height: 560, qty: 2, lockOrientation: true, edgeBanding: { top: false, bottom: false, left: false, right: true } },
  { label: "Top / Bottom", width: 764, height: 560, qty: 2, lockOrientation: true, edgeBanding: { top: true, bottom: false, left: false, right: false } },
  { label: "Shelf", width: 764, height: 540, qty: 2, lockOrientation: true, edgeBanding: { top: true, bottom: false, left: false, right: false } },
  { label: "Door", width: 396, height: 716, qty: 2, lockOrientation: true, edgeBanding: { top: true, bottom: true, left: true, right: true } },
  { label: "Drawer Front", width: 764, height: 180, qty: 1, lockOrientation: true, edgeBanding: { top: true, bottom: true, left: true, right: true } },
  { label: "Back Panel", width: 764, height: 704, qty: 1, lockOrientation: false, edgeBanding: { ...NO_BANDING } },
];

function convert(value: number, to: Unit): number {
  return to === "in" ? round(value / 25.4, 3) : round(value * 25.4, 1);
}

function sampleParts(unit: Unit): SheetPart[] {
  return SAMPLE_MM.map((s, i) => ({
    ...s,
    id: `sample-${i + 1}`,
    width: unit === "mm" ? s.width : convert(s.width, "in"),
    height: unit === "mm" ? s.height : convert(s.height, "in"),
    edgeBanding: { ...s.edgeBanding },
  }));
}

function defaultState(): CalcState {
  return { u: "mm", sw: 2440, sh: 1220, k: 3, p: sampleParts("mm") };
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function fmtBanding(total: number, unit: Unit): string {
  return unit === "mm" ? `${(total / 1000).toFixed(2)} m` : `${(total / 12).toFixed(1)} ft`;
}

function groupPieces(pieces: PlacedSheet["pieces"]) {
  const map = new Map<string, { label: string; w: number; h: number; count: number; rotated: boolean }>();
  for (const p of pieces) {
    const key = `${p.label}|${p.width}|${p.height}|${p.rotated}`;
    const g = map.get(key);
    if (g) g.count += 1;
    else map.set(key, { label: p.label || "Part", w: p.width, h: p.height, count: 1, rotated: p.rotated });
  }
  return Array.from(map.values());
}

function partColor(index: number): { fill: string; stroke: string } {
  const hue = (index * 53 + 12) % 360;
  return { fill: `hsl(${hue} 72% 83%)`, stroke: `hsl(${hue} 45% 32%)` };
}

/* ------------------------------ small inputs ------------------------------ */

function NumField({
  value,
  onChange,
  label,
  allowZero = false,
  className = "",
  placeholder,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  allowZero?: boolean;
  className?: string;
  placeholder?: string;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      aria-label={label}
      placeholder={placeholder ?? "0"}
      value={value === 0 && !allowZero ? "" : value}
      onChange={(e) => {
        const v = parseFloat(e.target.value);
        onChange(Number.isFinite(v) && v >= 0 ? v : 0);
      }}
      className={`tabular w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base md:text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30 ${className}`}
    />
  );
}

const EDGE_KEYS: Array<{ key: keyof EdgeBanding; short: string; name: string }> = [
  { key: "top", short: "T", name: "top" },
  { key: "bottom", short: "B", name: "bottom" },
  { key: "left", short: "L", name: "left" },
  { key: "right", short: "R", name: "right" },
];

/* -------------------------------- diagram --------------------------------- */

function SheetDiagram({
  sheet,
  width,
  height,
  colorIndex,
  kerf,
  unit,
  showCuts,
}: {
  sheet: PlacedSheet;
  width: number;
  height: number;
  colorIndex: (partId: string) => number;
  kerf: number;
  unit: Unit;
  showCuts: boolean;
}) {
  const big = Math.max(width, height);
  const fs = big / 55;
  const margin = fs * 4.4;
  const pad = fs * 0.8;
  const patternId = `hatch-${sheet.index}`;
  const step = fs * 0.75;
  const sw = fs * 0.08;
  const cutW = Math.max(kerf, fs * 0.3);
  const dim = "#0369a1";
  const dimY = -fs * 2.2;
  const dimX = -fs * 2.2;
  const cw = fs * 0.58; // approximate glyph width

  return (
    <svg
      viewBox={`${-margin} ${-margin} ${width + margin + pad} ${height + margin + pad}`}
      role="img"
      aria-label={`Cut diagram for sheet ${sheet.index} with ${sheet.pieces.length} pieces and ${sheet.remnants.length} usable remnants`}
      className="h-auto w-full"
    >
      <defs>
        <pattern
          id={patternId}
          width={step}
          height={step}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={step} height={step} fill="#f8fafc" />
          <line x1={0} y1={0} x2={0} y2={step} stroke="#cbd5e1" strokeWidth={fs * 0.14} />
        </pattern>
      </defs>

      {/* CAD dimension: full sheet width (top) */}
      <g stroke={dim} fill={dim} strokeWidth={fs * 0.09}>
        <line x1={0} y1={-fs * 0.3} x2={0} y2={dimY - fs * 0.6} />
        <line x1={width} y1={-fs * 0.3} x2={width} y2={dimY - fs * 0.6} />
        <line x1={0} y1={dimY} x2={width} y2={dimY} />
        <polygon stroke="none" points={`0,${dimY} ${fs * 0.9},${dimY - fs * 0.3} ${fs * 0.9},${dimY + fs * 0.3}`} />
        <polygon stroke="none" points={`${width},${dimY} ${width - fs * 0.9},${dimY - fs * 0.3} ${width - fs * 0.9},${dimY + fs * 0.3}`} />
        <text x={width / 2} y={dimY - fs * 0.45} textAnchor="middle" fontSize={fs * 1.15} fontWeight={600} stroke="none">
          {fmt(width)} {unit}
        </text>
      </g>

      {/* CAD dimension: full sheet height (left) */}
      <g stroke={dim} fill={dim} strokeWidth={fs * 0.09}>
        <line x1={-fs * 0.3} y1={0} x2={dimX - fs * 0.6} y2={0} />
        <line x1={-fs * 0.3} y1={height} x2={dimX - fs * 0.6} y2={height} />
        <line x1={dimX} y1={0} x2={dimX} y2={height} />
        <polygon stroke="none" points={`${dimX},0 ${dimX - fs * 0.3},${fs * 0.9} ${dimX + fs * 0.3},${fs * 0.9}`} />
        <polygon stroke="none" points={`${dimX},${height} ${dimX - fs * 0.3},${height - fs * 0.9} ${dimX + fs * 0.3},${height - fs * 0.9}`} />
        <text
          transform={`translate(${dimX - fs * 0.45} ${height / 2}) rotate(-90)`}
          textAnchor="middle"
          fontSize={fs * 1.15}
          fontWeight={600}
          stroke="none"
        >
          {fmt(height)} {unit}
        </text>
      </g>

      {/* Sheet with hatched offcut background */}
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        fill={`url(#${patternId})`}
        stroke="#334155"
        strokeWidth={fs * 0.14}
      />

      {/* Remnants: dashed outline + exact leftover dimensions */}
      {sheet.remnants.map((r, i) => {
        const dims = `${fmt(r.width)} × ${fmt(r.height)}`;
        const full = `Remnant: ${dims} ${unit}`;
        const vertical = r.width < fs * 4 && r.height > fs * 8;
        const along = (vertical ? r.height : r.width) - fs;
        const across = vertical ? r.width : r.height;
        const fits = (s: string) => s.length * cw <= along;
        let lines: string[] = [];
        if (across >= fs * 1.8) {
          if (fits(full)) lines = [full];
          else if (across >= fs * 3.4 && fits(`${dims} ${unit}`)) lines = ["Remnant", `${dims} ${unit}`];
          else if (fits(dims)) lines = [dims];
        }
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        return (
          <g key={`rem-${i}`}>
            <rect
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              fill="#10b981"
              fillOpacity={0.1}
              stroke="#047857"
              strokeWidth={fs * 0.14}
              strokeDasharray={`${fs * 0.7} ${fs * 0.45}`}
            />
            <g transform={`translate(${cx} ${cy})${vertical ? " rotate(-90)" : ""}`}>
              {lines.length === 1 && (
                <text x={0} y={fs * 0.35} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#065f46">
                  {lines[0]}
                </text>
              )}
              {lines.length === 2 && (
                <>
                  <text x={0} y={-fs * 0.25} textAnchor="middle" fontSize={fs} fontWeight={700} fill="#065f46">
                    {lines[0]}
                  </text>
                  <text x={0} y={fs * 1.0} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#065f46">
                    {lines[1]}
                  </text>
                </>
              )}
            </g>
          </g>
        );
      })}

      {/* Placed parts */}
      {sheet.pieces.map((p, i) => {
        const c = partColor(colorIndex(p.partId));
        const label = p.label || "Part";
        const dims = `${fmt(p.width)} × ${fmt(p.height)}`;
        const inset = fs * 0.2;
        const vertical = p.width < fs * 3.2 && p.height > fs * 6;
        const cx = p.x + p.width / 2;
        const cy = p.y + p.height / 2;

        const along = (vertical ? p.height : p.width) - fs * 0.6;
        const across = vertical ? p.width : p.height;
        const maxChars = Math.floor(along / cw);
        const shortLabel =
          label.length <= maxChars ? label : maxChars >= 3 ? label.slice(0, maxChars - 1) + "…" : "";
        const showDims = dims.length <= maxChars;
        const showLabel = shortLabel !== "" && across >= fs * 1.7;
        const twoLines = showLabel && showDims && across >= fs * 3.2;
        const dimsOnly = !showLabel && showDims && across >= fs * 1.7;
        const lineGap = fs * 0.6;
        const showBadge = p.rotated && p.width > fs * 3 && p.height > fs * 2.4;

        return (
          <g key={`${p.partId}-${i}`}>
            <rect
              x={p.x}
              y={p.y}
              width={p.width}
              height={p.height}
              fill={c.fill}
              stroke={c.stroke}
              strokeWidth={sw * 1.5}
            />
            {p.edges.top && (
              <line x1={p.x} y1={p.y + inset} x2={p.x + p.width} y2={p.y + inset} stroke="#e11d48" strokeWidth={fs * 0.22} />
            )}
            {p.edges.bottom && (
              <line x1={p.x} y1={p.y + p.height - inset} x2={p.x + p.width} y2={p.y + p.height - inset} stroke="#e11d48" strokeWidth={fs * 0.22} />
            )}
            {p.edges.left && (
              <line x1={p.x + inset} y1={p.y} x2={p.x + inset} y2={p.y + p.height} stroke="#e11d48" strokeWidth={fs * 0.22} />
            )}
            {p.edges.right && (
              <line x1={p.x + p.width - inset} y1={p.y} x2={p.x + p.width - inset} y2={p.y + p.height} stroke="#e11d48" strokeWidth={fs * 0.22} />
            )}
            <g transform={`translate(${cx} ${cy})${vertical ? " rotate(-90)" : ""}`}>
              {showLabel && (
                <text x={0} y={twoLines ? -lineGap : fs * 0.35} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#0f172a">
                  {shortLabel}
                </text>
              )}
              {twoLines && (
                <text x={0} y={lineGap + fs * 0.35} textAnchor="middle" fontSize={fs * 0.85} fill="#1e293b">
                  {dims}
                </text>
              )}
              {dimsOnly && (
                <text x={0} y={fs * 0.35} textAnchor="middle" fontSize={fs * 0.85} fill="#1e293b">
                  {dims}
                </text>
              )}
            </g>
            {showBadge && (
              <g>
                <circle cx={p.x + p.width - fs * 1.0} cy={p.y + fs * 1.0} r={fs * 0.7} fill="#0f172a" />
                <text x={p.x + p.width - fs * 1.0} y={p.y + fs * 1.0 + fs * 0.32} textAnchor="middle" fontSize={fs * 0.95} fill="#ffffff">
                  ↻
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* Cut lines (kerf), drawn on top and slightly exaggerated for visibility */}
      {showCuts && (
        <g fill="#ea580c" fillOpacity={0.9} aria-label="Cut lines">
          {sheet.pieces.map((p, i) => {
            const rx = p.x + p.width;
            const by = p.y + p.height;
            const rw = Math.min(cutW, width - rx);
            const bh = Math.min(cutW, height - by);
            return (
              <g key={`cut-${i}`}>
                {rw > 0 && <rect x={rx} y={p.y} width={rw} height={p.height} />}
                {bh > 0 && <rect x={p.x} y={by} width={p.width + Math.max(0, rw)} height={bh} />}
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}

/* ------------------------------- component -------------------------------- */

export default function SheetCutCalculator() {
  const [state, setState] = useState<CalcState>(defaultState);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [showCuts, setShowCuts] = useState(false);
  const [activeSheet, setActiveSheet] = useState(1);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [view, setView] = useState<MobileView>("edit");
  const [edgeOpenId, setEdgeOpenId] = useState<string | null>(null);
  const [openPartId, setOpenPartId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);

  // Load from ?s= share link first, then localStorage (always validated).
  useEffect(() => {
    const loaded = loadState<SheetState>(STORAGE_KEY, parseSheetState);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load saved state after hydration (SSR-safe)
    if (loaded) setState(loaded);
    setReady(true);
  }, []);

  // Auto-save.
  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage may be unavailable */
    }
  }, [ready, state]);

  const { u, sw, sh, k, p: parts } = state;

  const result = useMemo(
    () => optimizeSheets({ sheetWidth: sw, sheetHeight: sh, kerf: k, parts }),
    [sw, sh, k, parts]
  );

  const colorIndex = (partId: string) => Math.max(0, parts.findIndex((x) => x.id === partId));

  const patch = (next: Partial<CalcState>) => setState((s) => ({ ...s, ...next }));

  const updatePart = (id: string, change: Partial<SheetPart>) =>
    setState((s) => ({ ...s, p: s.p.map((x) => (x.id === id ? { ...x, ...change } : x)) }));

  const toggleEdge = (id: string, key: keyof EdgeBanding) =>
    setState((s) => ({
      ...s,
      p: s.p.map((x) =>
        x.id === id ? { ...x, edgeBanding: { ...x.edgeBanding, [key]: !x.edgeBanding[key] } } : x
      ),
    }));

  const addPart = () => {
    const id = makeId();
    setState((s) => ({
      ...s,
      p: [
        ...s.p,
        {
          id,
          label: `Part ${s.p.length + 1}`,
          width: 0,
          height: 0,
          qty: 1,
          lockOrientation: false,
          edgeBanding: { ...NO_BANDING },
        },
      ],
    }));
    setOpenPartId(id);
    setEdgeOpenId(null);
  };

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    setConfirmClear(false);
    setOpenPartId(null);
    patch({ p: [] });
  };

  const switchUnit = (to: Unit) => {
    if (to === u) return;
    setState((s) => ({
      u: to,
      sw: convert(s.sw, to),
      sh: convert(s.sh, to),
      k: to === "in" ? round(s.k / 25.4, 4) : round(s.k * 25.4, 2),
      p: s.p.map((x) => ({ ...x, width: convert(x.width, to), height: convert(x.height, to) })),
    }));
  };

  const copyLink = async () => {
    try {
      const { url, tooLong } = buildShareUrl(state);
      if (tooLong) {
        setShareNote("This project is too large for a share link. Use Print / Save PDF instead.");
        window.setTimeout(() => setShareNote(""), 5000);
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

  const unitLabel = u === "mm" ? "mm" : "in";
  const hasParts = parts.some((x) => x.qty > 0);
  const active = Math.min(Math.max(activeSheet, 1), Math.max(1, result.sheets.length));

  const presetIndex = SHEET_PRESETS.findIndex((pr) => Math.abs(sw - pr[u][0]) < 0.01 && Math.abs(sh - pr[u][1]) < 0.01);
  const btn =
    "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-teal-700 md:text-sm";

  return (
    <section aria-label="2D sheet cut optimizer" className="space-y-4 md:space-y-6">
      <LiveStatsBar
        stats={[
          { label: "Sheets", value: String(result.sheets.length) },
          { label: "Efficiency", value: `${result.efficiency.toFixed(1)}%` },
          { label: "Waste", value: `${result.waste.toFixed(1)}%` },
        ]}
      />

      {/* ===================== EDIT PANE ===================== */}
      <div className={`no-print space-y-4 md:space-y-6 ${view === "preview" ? "hidden md:block" : ""}`}>
        {/* Sheet & blade */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold md:text-lg">Sheet &amp; blade</h2>
            <div role="group" aria-label="Units" className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-semibold md:text-sm">
              {(["mm", "in"] as Unit[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={u === opt}
                  onClick={() => switchUnit(opt)}
                  className={`min-h-[40px] px-3.5 ${u === opt ? "bg-teal-700 text-white" : "bg-white text-slate-700 hover:bg-slate-100"}`}
                >
                  <span className="md:hidden">{opt}</span>
                  <span className="hidden md:inline">{opt === "mm" ? "Metric (mm)" : "Imperial (in)"}</span>
                </button>
              ))}
            </div>
          </div>

          {/* presets: pills on desktop, picker on phones */}
          <div className="mt-3 hidden flex-wrap gap-2 md:flex">
            {SHEET_PRESETS.map((pr) => {
              const [w, h] = pr[u];
              const on = Math.abs(sw - w) < 0.01 && Math.abs(sh - h) < 0.01;
              return (
                <button
                  key={pr.label}
                  type="button"
                  onClick={() => patch({ sw: w, sh: h })}
                  aria-pressed={on}
                  className={`rounded-full border px-3 py-1 text-sm font-medium ${on ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-300 bg-white text-slate-700 hover:border-teal-700"}`}
                >
                  {pr.label}
                </button>
              );
            })}
          </div>
          <label className="mt-3 block md:hidden">
            <span className="mb-1 block text-xs font-medium text-slate-600">Standard sheet size</span>
            <select
              value={presetIndex >= 0 ? String(presetIndex) : "custom"}
              onChange={(e) => {
                const idx = parseInt(e.target.value, 10);
                if (Number.isFinite(idx) && SHEET_PRESETS[idx]) {
                  const [w, h] = SHEET_PRESETS[idx][u];
                  patch({ sw: w, sh: h });
                }
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
            >
              {SHEET_PRESETS.map((pr, i) => (
                <option key={pr.label} value={String(i)}>
                  {pr.label}
                </option>
              ))}
              <option value="custom" disabled>
                Custom size
              </option>
            </select>
          </label>

          <div className="mt-3 grid grid-cols-3 gap-2 md:gap-4">
            <label className="block text-xs md:text-sm">
              <span className="mb-1 block font-medium text-slate-600 md:text-slate-700">Width ({unitLabel})</span>
              <NumField label="Sheet width" value={sw} onChange={(v) => patch({ sw: v })} />
            </label>
            <label className="block text-xs md:text-sm">
              <span className="mb-1 block font-medium text-slate-600 md:text-slate-700">Height ({unitLabel})</span>
              <NumField label="Sheet height" value={sh} onChange={(v) => patch({ sh: v })} />
            </label>
            <label className="block text-xs md:text-sm">
              <span className="mb-1 block font-medium text-slate-600 md:text-slate-700">Kerf ({unitLabel})</span>
              <NumField label="Blade kerf" allowZero value={k} onChange={(v) => patch({ k: v })} />
            </label>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Kerf is the saw-cut width.{" "}
            <button type="button" onClick={() => patch({ k: 0 })} className="font-semibold text-teal-800 underline underline-offset-2">
              Glass or scored cut? Set kerf to 0
            </button>
          </p>
        </div>

        {/* Parts */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold md:text-lg">
              Parts <span className="text-sm font-normal text-slate-500">({parts.length})</span>
            </h2>
            <button type="button" onClick={addPart} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 md:text-sm">
              <Plus className="h-4 w-4" aria-hidden="true" /> Add part
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { patch({ p: sampleParts(u) }); setOpenPartId(null); }} className={btn}>
              <PackageOpen className="h-4 w-4" aria-hidden="true" />
              <span className="md:hidden">Load sample</span>
              <span className="hidden md:inline">Load Sample Cabinet Project</span>
            </button>
            <button type="button" onClick={clearAll} className={`${btn} ${confirmClear ? "border-rose-500 bg-rose-50 text-rose-700" : ""}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {confirmClear ? "Tap again to clear all" : "New project"}
            </button>
          </div>

          <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 md:text-sm">
            <summary className="flex min-h-[40px] cursor-pointer items-center font-semibold text-teal-800">What are Grain and Edge Band?</summary>
            <div className="mt-2 space-y-2">
              <p>
                <strong>Grain:</strong> boards like veneered plywood or laminate have a visible pattern along the
                sheet. Turn Grain on and the part is never turned 90°, so its pattern matches the rest of your
                furniture. Leave it off for hidden parts (backs, shelves) so the tool can rotate them and waste less.
              </p>
              <p>
                <strong>Edge band:</strong> the thin tape glued on a part&rsquo;s visible cut edges. Choose which
                edges get tape: <strong>T</strong>op, <strong>B</strong>ottom, <strong>L</strong>eft,{" "}
                <strong>R</strong>ight, as the part is drawn (width runs left to right). Taped edges show as red
                lines, and the total tape length is added up so you know how much to buy.
              </p>
            </div>
          </details>

          {/* Phones: collapsed rows that open into an editor */}
          <div className="mt-3 space-y-2 md:hidden">
            {parts.map((part, idx) => {
              const c = partColor(idx);
              const name = part.label || `Part ${idx + 1}`;
              const bandCount = EDGE_KEYS.filter((e) => part.edgeBanding[e.key]).length;
              const isOpen = openPartId === part.id;
              const edgeOpen = edgeOpenId === part.id;
              const sized = part.width > 0 && part.height > 0;
              return (
                <div key={part.id} className={`rounded-xl border ${isOpen ? "border-teal-600 bg-white shadow-sm" : "border-slate-200 bg-slate-50/70"}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`${name}, ${sized ? `${fmt(part.width)} by ${fmt(part.height)} ${unitLabel}` : "size not set"}, quantity ${part.qty}`}
                    onClick={() => {
                      setOpenPartId(isOpen ? null : part.id);
                      setEdgeOpenId(null);
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2.5 px-3 py-2 text-left"
                  >
                    <span aria-hidden="true" className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: c.stroke }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{name}</span>
                      <span className={`tabular block text-xs ${sized ? "text-slate-600" : "font-medium text-amber-700"}`}>
                        {sized ? `${fmt(part.width)} × ${fmt(part.height)} ${unitLabel}` : "Tap to set size"}
                      </span>
                    </span>
                    {part.lockOrientation && <Lock className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />}
                    {bandCount > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-50 px-1.5 py-0.5 text-xs font-semibold text-rose-700">E{bandCount}</span>
                    )}
                    <span className="tabular shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-800">×{part.qty}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>

                  {isOpen && (
                    <div className="space-y-2.5 border-t border-slate-200 px-3 pb-3 pt-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Label for part ${idx + 1}`}
                          value={part.label}
                          maxLength={60}
                          placeholder="Part name (e.g. Door)"
                          onChange={(e) => updatePart(part.id, { label: e.target.value })}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-medium focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                        />
                        <button
                          type="button"
                          aria-label={`Delete ${name}`}
                          onClick={() => {
                            setState((st) => ({ ...st, p: st.p.filter((x) => x.id !== part.id) }));
                            setOpenPartId(null);
                          }}
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-0.5 block text-xs font-medium text-slate-600">Width ({unitLabel})</span>
                          <NumField label={`Width of ${name}`} placeholder="0" value={part.width} onChange={(v) => updatePart(part.id, { width: v })} />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-xs font-medium text-slate-600">Height ({unitLabel})</span>
                          <NumField label={`Height of ${name}`} placeholder="0" value={part.height} onChange={(v) => updatePart(part.id, { height: v })} />
                        </label>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-600">Quantity</span>
                        <QtyStepper label={`Quantity of ${name}`} value={part.qty} onChange={(v) => updatePart(part.id, { qty: v })} />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          aria-pressed={part.lockOrientation}
                          onClick={() => updatePart(part.id, { lockOrientation: !part.lockOrientation })}
                          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${part.lockOrientation ? "border-teal-700 bg-teal-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}
                        >
                          {part.lockOrientation ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Unlock className="h-4 w-4" aria-hidden="true" />}
                          Grain {part.lockOrientation ? "locked" : "free"}
                        </button>
                        <button
                          type="button"
                          aria-expanded={edgeOpen}
                          onClick={() => setEdgeOpenId(edgeOpen ? null : part.id)}
                          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${bandCount > 0 ? "border-rose-500 bg-rose-50 text-rose-700" : "border-slate-300 bg-white text-slate-700"}`}
                        >
                          Edge band{bandCount > 0 ? ` (${bandCount})` : ""}
                        </button>
                      </div>
                      {edgeOpen && (
                        <div className="flex items-center gap-2" role="group" aria-label={`Edge banding for ${name}`}>
                          {EDGE_KEYS.map((e) => (
                            <button
                              key={e.key}
                              type="button"
                              aria-pressed={part.edgeBanding[e.key]}
                              aria-label={`Edge banding ${e.name} for ${name}`}
                              onClick={() => toggleEdge(part.id, e.key)}
                              className={`h-10 w-10 rounded-full border text-sm font-semibold ${part.edgeBanding[e.key] ? "border-rose-600 bg-rose-600 text-white" : "border-slate-300 bg-white text-slate-600"}`}
                            >
                              {e.short}
                            </button>
                          ))}
                          <span className="text-xs text-slate-500">Top · Bottom · Left · Right</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {parts.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">No parts yet. Tap &ldquo;Add part&rdquo; or load the sample.</p>
            )}
            {parts.length > 2 && (
              <button type="button" onClick={addPart} className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-teal-600 bg-teal-50/50 text-sm font-semibold text-teal-800">
                <Plus className="h-4 w-4" aria-hidden="true" /> Add part
              </button>
            )}
          </div>

          {/* Desktop: compact table */}
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="pb-2 pr-2 font-medium">Label</th>
                  <th className="pb-2 pr-2 font-medium">Width ({unitLabel})</th>
                  <th className="pb-2 pr-2 font-medium">Height ({unitLabel})</th>
                  <th className="pb-2 pr-2 font-medium">Qty</th>
                  <th className="pb-2 pr-2 font-medium" title="Stops the part being rotated 90 degrees so the board grain direction is kept">Lock Grain</th>
                  <th className="pb-2 pr-2 font-medium" title="Edge banding on top, bottom, left, right">
                    Edge Banding
                  </th>
                  <th className="pb-2 font-medium">
                    <span className="sr-only">Delete</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {parts.map((part, idx) => {
                  const c = partColor(idx);
                  return (
                    <tr key={part.id} className="border-b border-slate-100 align-middle">
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 rounded-sm border"
                            style={{ background: c.fill, borderColor: c.stroke }}
                          />
                          <input
                            type="text"
                            aria-label={`Label for part ${idx + 1}`}
                            value={part.label}
                            maxLength={60}
                            onChange={(e) => updatePart(part.id, { label: e.target.value })}
                            className="w-full min-w-[110px] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base md:text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                          />
                        </div>
                      </td>
                      <td className="w-28 py-2 pr-2">
                        <NumField label={`Width of ${part.label || `part ${idx + 1}`}`} value={part.width} onChange={(v) => updatePart(part.id, { width: v })} />
                      </td>
                      <td className="w-28 py-2 pr-2">
                        <NumField label={`Height of ${part.label || `part ${idx + 1}`}`} value={part.height} onChange={(v) => updatePart(part.id, { height: v })} />
                      </td>
                      <td className="w-20 py-2 pr-2">
                        <NumField label={`Quantity of ${part.label || `part ${idx + 1}`}`} value={part.qty} onChange={(v) => updatePart(part.id, { qty: Math.floor(v) })} />
                      </td>
                      <td className="py-2 pr-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={part.lockOrientation}
                            onChange={(e) => updatePart(part.id, { lockOrientation: e.target.checked })}
                            className="h-4 w-4 accent-teal-700"
                          />
                          {part.lockOrientation ? (
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Unlock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          )}
                          <span className="sr-only">Lock grain for {part.label || `part ${idx + 1}`}</span>
                        </label>
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex gap-1">
                          {EDGE_KEYS.map((e) => (
                            <button
                              key={e.key}
                              type="button"
                              aria-pressed={part.edgeBanding[e.key]}
                              aria-label={`Edge banding ${e.name} for ${part.label || `part ${idx + 1}`}`}
                              onClick={() => toggleEdge(part.id, e.key)}
                              className={`h-7 w-7 rounded border text-xs font-semibold ${part.edgeBanding[e.key] ? "border-rose-600 bg-rose-600 text-white" : "border-slate-300 bg-white text-slate-600 hover:border-rose-400"}`}
                            >
                              {e.short}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          aria-label={`Delete ${part.label || `part ${idx + 1}`}`}
                          onClick={() => setState((s) => ({ ...s, p: s.p.filter((x) => x.id !== part.id) }))}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {parts.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-500">
                      No parts yet. Add a part or load the sample cabinet project.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 hidden text-xs text-slate-500 md:block">
            Edge banding flags are T(op), B(ottom), L(eft), R(ight) edges of the part as drawn (width runs left to right). Lock Grain stops the optimizer rotating a part 90°.
          </p>
        </div>
      </div>

      {/* ===================== PREVIEW PANE ===================== */}
      <div className={`print-show space-y-4 md:space-y-6 ${view === "edit" ? "hidden md:block" : ""}`}>
        <div className="print-only mb-4">
          <h2 className="text-xl font-bold">2D Sheet Cut Plan — Aviore.space</h2>
          <p className="text-sm">
            Sheet {fmt(sw)} × {fmt(sh)} {unitLabel} · Kerf {fmt(k)} {unitLabel}
          </p>
        </div>

        <div className="kpi-grid hidden grid-cols-2 gap-3 md:grid lg:grid-cols-5" aria-live="polite">
          {[
            { label: "Sheets Needed", value: String(result.sheets.length) },
            { label: "Efficiency", value: `${result.efficiency.toFixed(1)}%` },
            { label: "Waste", value: `${result.waste.toFixed(1)}%` },
            { label: "Total Edge Banding", value: fmtBanding(result.totalEdgeBanding, u) },
            {
              label: "Largest Remnant",
              value: result.largestRemnant ? `${fmt(result.largestRemnant.width)} × ${fmt(result.largestRemnant.height)} ${unitLabel}` : "—",
            },
          ].map((kpi) => (
            <div key={kpi.label} className="print-card rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm text-slate-600">{kpi.label}</p>
              <p className="tabular mt-1 text-xl font-bold text-slate-900 sm:text-2xl">{kpi.value}</p>
            </div>
          ))}
        </div>

        {/* phone summary: tape + remnant (the other numbers live in the top bar) */}
        <div className="grid grid-cols-2 gap-2 md:hidden">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">Edge band tape</p>
            <p className="tabular text-sm font-bold text-slate-900">{fmtBanding(result.totalEdgeBanding, u)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">Largest offcut</p>
            <p className="tabular text-sm font-bold text-slate-900">
              {result.largestRemnant ? `${fmt(result.largestRemnant.width)} × ${fmt(result.largestRemnant.height)}` : "—"}
            </p>
          </div>
        </div>

        {result.unplacedParts.length > 0 && (
          <div role="alert" className="print-card rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 md:p-4">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Some parts could not be placed
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-xs md:text-sm">
              {result.unplacedParts.map((up) => (
                <li key={up.partId}>
                  {up.count}× {up.label} ({fmt(up.width)}×{fmt(up.height)} {unitLabel}): {up.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="no-print grid grid-cols-3 gap-2 md:flex md:flex-wrap">
          <button type="button" onClick={copyLink} className={btn}>
            {copied ? <Check className="h-4 w-4 text-teal-700" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
            <span className="md:hidden">{copied ? "Copied" : "Share"}</span>
            <span className="hidden md:inline">{copied ? "Link copied" : "Copy Share Link"}</span>
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-700 md:text-sm">
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span className="md:hidden">PDF</span>
            <span className="hidden md:inline">Print / Save Shop PDF</span>
          </button>
          <button
            type="button"
            aria-pressed={showCuts}
            onClick={() => setShowCuts((v) => !v)}
            className={`${btn} ${showCuts ? "border-orange-500 bg-orange-50 text-orange-800" : ""}`}
          >
            <Scissors className="h-4 w-4" aria-hidden="true" />
            <span className="md:hidden">Cuts</span>
            <span className="hidden md:inline">Highlight Cut Lines (Kerf)</span>
          </button>
        </div>
        {shareNote && (
          <p role="status" className="no-print text-sm font-medium text-amber-800">
            {shareNote}
          </p>
        )}
        {result.strategy && (
          <p className="no-print hidden text-xs text-slate-500 md:block">Best of 4 MaxRects passes: {result.strategy}.</p>
        )}

        {result.sheets.length === 0 ? (
          <div className="no-print rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            {hasParts ? "Set a width and height for each part to see the cut diagram." : "Add parts to see your cut diagrams."}
          </div>
        ) : (
          <div id="sheet-diagrams" className="scroll-mt-24 space-y-3">
            <div className="no-print flex items-center gap-2">
              <SheetSelector count={result.sheets.length} active={active} onChange={setActiveSheet} noun="Sheet" />
              <ZoomToggle zoom={zoom} onChange={setZoom} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
              {result.sheets.map((sheet) => (
                <figure
                  key={sheet.index}
                  className={`sheet-fig print-card rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm sm:p-4 ${sheet.index === active ? "" : "hidden md:block"}`}
                >
                  <figcaption className="mb-2 flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">
                        Sheet {sheet.index} of {result.sheets.length}
                      </span>
                      <span className="tabular block text-xs text-slate-600">
                        {sheet.pieces.length} pieces · {sheet.efficiency.toFixed(1)}% used
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewer(sheet.index)}
                      aria-label={`Open sheet ${sheet.index} full screen`}
                      className="no-print inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-teal-700"
                    >
                      <Maximize2 className="h-4 w-4" aria-hidden="true" /> Full screen
                    </button>
                  </figcaption>
                  <ZoomFrame zoom={zoom}>
                    <SheetDiagram sheet={sheet} width={result.sheetWidth} height={result.sheetHeight} colorIndex={colorIndex} kerf={k} unit={u} showCuts={showCuts} />
                  </ZoomFrame>
                  <p className="tabular mt-2 text-xs font-medium text-emerald-800">
                    {sheet.remnants.length > 0
                      ? `Offcuts: ${sheet.remnants.map((r) => `${fmt(r.width)} × ${fmt(r.height)}`).join(" · ")} ${unitLabel}`
                      : "No usable offcut on this sheet."}
                  </p>
                  <details className="mt-2 text-xs text-slate-700">
                    <summary className="flex min-h-[40px] cursor-pointer items-center font-semibold text-teal-800">Pieces on this sheet ({sheet.pieces.length})</summary>
                    <ul className="tabular mt-1 space-y-0.5">
                      {groupPieces(sheet.pieces).map((g) => (
                        <li key={`${g.label}-${g.w}-${g.h}-${g.rotated}`} className="flex justify-between gap-2">
                          <span className="truncate">
                            {g.label}
                            {g.rotated ? " ↻" : ""}
                          </span>
                          <span className="shrink-0">
                            {fmt(g.w)} × {fmt(g.h)} {unitLabel} · ×{g.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </figure>
              ))}
            </div>
            <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-white px-3 py-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm border border-slate-300 bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_2px,#fff_2px,#fff_4px)]" />Offcut</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm border border-dashed border-emerald-600 bg-emerald-50" />Usable remnant</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-rose-600" />Edge band</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-orange-600" />Saw cut (drawn wider than real)</span>
              <span>↻ rotated 90°</span>
            </div>
          </div>
        )}
      </div>

      <ZoomableModal open={viewer !== null} title={`Sheet ${viewer ?? ""} of ${result.sheets.length}`} onClose={() => setViewer(null)}>
        {viewer !== null && result.sheets[viewer - 1] && (
          <SheetDiagram sheet={result.sheets[viewer - 1]} width={result.sheetWidth} height={result.sheetHeight} colorIndex={colorIndex} kerf={k} unit={u} showCuts={showCuts} />
        )}
      </ZoomableModal>

      {viewer === null && <BottomModeBar view={view} onViewChange={setView} editLabel="Edit Parts" previewLabel="Diagram" />}
    </section>
  );
}
