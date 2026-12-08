"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Link2,
  Maximize2,
  PackageOpen,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import {
  makeId,
  optimizeLinear,
  round,
  type LinearItem,
  type PackedBar,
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
import { buildShareUrl, loadState, parseLinearState, type LinearState } from "@/lib/safeState";

type Unit = "mm" | "in";

type CalcState = LinearState;

const STORAGE_KEY = "aviore:linear-cut:v1";

const STOCK_PRESETS: Array<{ label: string; unit: Unit; value: number }> = [
  { label: "2400 mm", unit: "mm", value: 2400 },
  { label: "6000 mm", unit: "mm", value: 6000 },
  { label: "96 in", unit: "in", value: 96 },
  { label: "240 in", unit: "in", value: 240 },
];

const SAMPLE_MM: Array<Omit<LinearItem, "id">> = [
  { label: "Rail", length: 1200, qty: 4 },
  { label: "Leg", length: 720, qty: 8 },
  { label: "Brace", length: 450, qty: 6 },
  { label: "Cross Bar", length: 900, qty: 3 },
  { label: "Spacer", length: 150, qty: 10 },
];

function convert(value: number, to: Unit): number {
  return to === "in" ? round(value / 25.4, 3) : round(value * 25.4, 1);
}

function sampleItems(unit: Unit): LinearItem[] {
  return SAMPLE_MM.map((s, i) => ({
    ...s,
    id: `sample-${i + 1}`,
    length: unit === "mm" ? s.length : convert(s.length, "in"),
  }));
}

function defaultState(): CalcState {
  return { u: "mm", s: 2400, k: 3, i: sampleItems("mm") };
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function itemColor(index: number): { fill: string; stroke: string } {
  const hue = (index * 53 + 12) % 360;
  return { fill: `hsl(${hue} 72% 83%)`, stroke: `hsl(${hue} 45% 32%)` };
}

function NumField({
  value,
  onChange,
  label,
  allowZero = false,
  placeholder,
  className = "",
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  allowZero?: boolean;
  placeholder?: string;
  className?: string;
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

function BarDiagram({
  bar,
  stock,
  unit,
  colorIndex,
}: {
  bar: PackedBar;
  stock: number;
  unit: Unit;
  colorIndex: (id: string) => number;
}) {
  const W = 1000;
  const H = 84;
  const scale = W / stock;
  const patternId = `bar-hatch-${bar.index}`;
  const offcutStart = bar.used * scale;
  const offcutWidth = W - offcutStart;

  return (
    <svg
      viewBox={`-2 -2 ${W + 4} ${H + 4}`}
      role="img"
      aria-label={`Pipe ${bar.index}: ${bar.cuts.length} cuts, offcut ${fmt(bar.leftover)} ${unit}`}
      className="h-auto w-full"
    >
      <defs>
        <pattern id={patternId} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="8" height="8" fill="#f8fafc" />
          <line x1="0" y1="0" x2="0" y2="8" stroke="#cbd5e1" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={W} height={H} fill={`url(#${patternId})`} stroke="#334155" strokeWidth={1.5} />
      {bar.cuts.map((c, i) => {
        const x = c.start * scale;
        const w = c.length * scale;
        const col = itemColor(colorIndex(c.itemId));
        const label = c.label || "Piece";
        const lenText = fmt(c.length);
        const charsFit = Math.floor((w - 6) / 12);
        const showLabel = charsFit >= 3;
        const shownLabel = label.length <= charsFit ? label : label.slice(0, Math.max(1, charsFit - 1)) + "…";
        const showLen = lenText.length <= charsFit && H >= 40;
        return (
          <g key={`${c.itemId}-${i}`}>
            <rect x={x} y={0} width={w} height={H} fill={col.fill} stroke={col.stroke} strokeWidth={1.5} />
            {showLabel && (
              <text x={x + w / 2} y={showLen ? H / 2 - 8 : H / 2 + 8} textAnchor="middle" fontSize={22} fontWeight={600} fill="#0f172a">
                {shownLabel}
              </text>
            )}
            {showLen && (
              <text x={x + w / 2} y={H / 2 + 20} textAnchor="middle" fontSize={19} fill="#1e293b">
                {lenText}
              </text>
            )}
          </g>
        );
      })}
      {bar.leftover > 0 && offcutWidth > 120 && (
        <g>
          <rect x={offcutStart + 4} y={H / 2 - 15} width={offcutWidth - 8} height={30} rx={3} fill="#ffffff" fillOpacity={0.9} />
          <text x={offcutStart + offcutWidth / 2} y={H / 2 + 6} textAnchor="middle" fontSize={18} fill="#475569">
            offcut {fmt(bar.leftover)}
          </text>
        </g>
      )}
    </svg>
  );
}

export default function LinearCutCalculator() {
  const [state, setState] = useState<CalcState>(defaultState);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [activeBar, setActiveBar] = useState(1);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [view, setView] = useState<MobileView>("edit");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);

  useEffect(() => {
    const loaded = loadState<LinearState>(STORAGE_KEY, parseLinearState);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load saved state after hydration (SSR-safe)
    if (loaded) setState(loaded);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage may be unavailable */
    }
  }, [ready, state]);

  const { u, s: stock, k, i: items } = state;

  const result = useMemo(
    () => optimizeLinear({ stockLength: stock, kerf: k, items }),
    [stock, k, items]
  );

  const colorIndex = (id: string) => Math.max(0, items.findIndex((x) => x.id === id));
  const patch = (next: Partial<CalcState>) => setState((s) => ({ ...s, ...next }));
  const updateItem = (id: string, change: Partial<LinearItem>) =>
    setState((s) => ({ ...s, i: s.i.map((x) => (x.id === id ? { ...x, ...change } : x)) }));

  const addItem = () => {
    const id = makeId();
    setState((s) => ({
      ...s,
      i: [...s.i, { id, label: `Piece ${s.i.length + 1}`, length: 0, qty: 1 }],
    }));
    setOpenId(id);
  };

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    setConfirmClear(false);
    setOpenId(null);
    patch({ i: [] });
  };

  const switchUnit = (to: Unit) => {
    if (to === u) return;
    setState((s) => ({
      u: to,
      s: convert(s.s, to),
      k: to === "in" ? round(s.k / 25.4, 4) : round(s.k * 25.4, 2),
      i: s.i.map((x) => ({ ...x, length: convert(x.length, to) })),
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

  const unitLabel = u;
  const totalOffcut = result.totalOffcut;
  const active = Math.min(Math.max(activeBar, 1), Math.max(1, result.bars.length));

  const presetKey = STOCK_PRESETS.findIndex((pr) => pr.unit === u && Math.abs(stock - pr.value) < 0.01);
  const applyPreset = (pr: { unit: Unit; value: number }) => {
    if (pr.unit === u) {
      patch({ s: pr.value });
    } else {
      setState((st) => ({
        u: pr.unit,
        s: pr.value,
        k: pr.unit === "in" ? round(st.k / 25.4, 4) : round(st.k * 25.4, 2),
        i: st.i.map((x) => ({ ...x, length: convert(x.length, pr.unit) })),
      }));
    }
  };
  const btn =
    "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-teal-700 md:text-sm";

  return (
    <section aria-label="Pipe cut optimizer" className="space-y-4 md:space-y-6">
      <LiveStatsBar
        stats={[
          { label: "Pipes", value: String(result.bars.length) },
          { label: "Efficiency", value: `${result.efficiency.toFixed(1)}%` },
          { label: "Waste", value: `${result.waste.toFixed(1)}%` },
        ]}
      />

      {/* ===================== EDIT PANE ===================== */}
      <div className={`no-print space-y-4 md:space-y-6 ${view === "preview" ? "hidden md:block" : ""}`}>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold md:text-lg">Pipe stock &amp; cutter</h2>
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
          <p className="mt-1 text-xs text-slate-600 md:text-sm">
            Enter the length of the pipe you buy and the pieces you need. Works for steel bars, aluminium profiles and lumber too.
          </p>

          <div className="mt-3 hidden flex-wrap gap-2 md:flex">
            {STOCK_PRESETS.map((pr) => {
              const on = u === pr.unit && Math.abs(stock - pr.value) < 0.01;
              return (
                <button
                  key={pr.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => applyPreset(pr)}
                  className={`rounded-full border px-3 py-1 text-sm font-medium ${on ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-300 bg-white text-slate-700 hover:border-teal-700"}`}
                >
                  {pr.label}
                </button>
              );
            })}
          </div>
          <label className="mt-3 block md:hidden">
            <span className="mb-1 block text-xs font-medium text-slate-600">Standard pipe length</span>
            <select
              value={presetKey >= 0 ? String(presetKey) : "custom"}
              onChange={(e) => {
                const idx = parseInt(e.target.value, 10);
                if (Number.isFinite(idx) && STOCK_PRESETS[idx]) applyPreset(STOCK_PRESETS[idx]);
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
            >
              {STOCK_PRESETS.map((pr, i) => (
                <option key={pr.label} value={String(i)}>
                  {pr.label}
                </option>
              ))}
              <option value="custom" disabled>
                Custom length
              </option>
            </select>
          </label>

          <div className="mt-3 grid grid-cols-2 gap-2 md:gap-4">
            <label className="block text-xs md:text-sm">
              <span className="mb-1 block font-medium text-slate-600 md:text-slate-700">Pipe length ({unitLabel})</span>
              <NumField label="Pipe length" value={stock} onChange={(v) => patch({ s: v })} />
            </label>
            <label className="block text-xs md:text-sm">
              <span className="mb-1 block font-medium text-slate-600 md:text-slate-700">Cut width ({unitLabel})</span>
              <NumField label="Cut width kerf" allowZero value={k} onChange={(v) => patch({ k: v })} />
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold md:text-lg">
              Pipe cut list <span className="text-sm font-normal text-slate-500">({items.length})</span>
            </h2>
            <button type="button" onClick={addItem} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 md:text-sm">
              <Plus className="h-4 w-4" aria-hidden="true" /> Add piece
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { patch({ i: sampleItems(u) }); setOpenId(null); }} className={btn}>
              <PackageOpen className="h-4 w-4" aria-hidden="true" />
              <span className="md:hidden">Load sample</span>
              <span className="hidden md:inline">Load Sample Project</span>
            </button>
            <button type="button" onClick={clearAll} className={`${btn} ${confirmClear ? "border-rose-500 bg-rose-50 text-rose-700" : ""}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {confirmClear ? "Tap again to clear all" : "New project"}
            </button>
          </div>

          {/* Phones: collapsed rows that open into an editor */}
          <div className="mt-3 space-y-2 md:hidden">
            {items.map((it, idx) => {
              const c = itemColor(idx);
              const name = it.label || `Piece ${idx + 1}`;
              const isOpen = openId === it.id;
              const sized = it.length > 0;
              return (
                <div key={it.id} className={`rounded-xl border ${isOpen ? "border-teal-600 bg-white shadow-sm" : "border-slate-200 bg-slate-50/70"}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`${name}, ${sized ? `${fmt(it.length)} ${unitLabel}` : "length not set"}, quantity ${it.qty}`}
                    onClick={() => setOpenId(isOpen ? null : it.id)}
                    className="flex min-h-[52px] w-full items-center gap-2.5 px-3 py-2 text-left"
                  >
                    <span aria-hidden="true" className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: c.stroke }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{name}</span>
                      <span className={`tabular block text-xs ${sized ? "text-slate-600" : "font-medium text-amber-700"}`}>
                        {sized ? `${fmt(it.length)} ${unitLabel}` : "Tap to set length"}
                      </span>
                    </span>
                    <span className="tabular shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-800">×{it.qty}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {isOpen && (
                    <div className="space-y-2.5 border-t border-slate-200 px-3 pb-3 pt-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Label for piece ${idx + 1}`}
                          value={it.label}
                          maxLength={60}
                          placeholder="Piece name"
                          onChange={(e) => updateItem(it.id, { label: e.target.value })}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-medium focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                        />
                        <button
                          type="button"
                          aria-label={`Delete ${name}`}
                          onClick={() => {
                            setState((st) => ({ ...st, i: st.i.filter((x) => x.id !== it.id) }));
                            setOpenId(null);
                          }}
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <label className="block">
                        <span className="mb-0.5 block text-xs font-medium text-slate-600">Length ({unitLabel})</span>
                        <NumField label={`Length of ${name}`} placeholder="0" value={it.length} onChange={(v) => updateItem(it.id, { length: v })} />
                      </label>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-600">Quantity</span>
                        <QtyStepper label={`Quantity of ${name}`} value={it.qty} onChange={(v) => updateItem(it.id, { qty: v })} />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {items.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">No pieces yet. Tap &ldquo;Add piece&rdquo; or load the sample.</p>
            )}
            {items.length > 2 && (
              <button type="button" onClick={addItem} className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-teal-600 bg-teal-50/50 text-sm font-semibold text-teal-800">
                <Plus className="h-4 w-4" aria-hidden="true" /> Add piece
              </button>
            )}
          </div>

          {/* Desktop: compact table */}
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="pb-2 pr-2 font-medium">Label</th>
                  <th className="pb-2 pr-2 font-medium">Length ({unitLabel})</th>
                  <th className="pb-2 pr-2 font-medium">Qty</th>
                  <th className="pb-2 font-medium">
                    <span className="sr-only">Delete</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const c = itemColor(idx);
                  const name = it.label || `piece ${idx + 1}`;
                  return (
                    <tr key={it.id} className="border-b border-slate-100">
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-sm border" style={{ background: c.fill, borderColor: c.stroke }} />
                          <input
                            type="text"
                            aria-label={`Label for piece ${idx + 1}`}
                            value={it.label}
                            maxLength={60}
                            onChange={(e) => updateItem(it.id, { label: e.target.value })}
                            className="w-full min-w-[110px] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-base md:text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                          />
                        </div>
                      </td>
                      <td className="w-36 py-2 pr-2">
                        <NumField label={`Length of ${name}`} value={it.length} onChange={(v) => updateItem(it.id, { length: v })} />
                      </td>
                      <td className="w-24 py-2 pr-2">
                        <NumField label={`Quantity of ${name}`} value={it.qty} onChange={(v) => updateItem(it.id, { qty: Math.floor(v) })} />
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          aria-label={`Delete ${name}`}
                          onClick={() => setState((s) => ({ ...s, i: s.i.filter((x) => x.id !== it.id) }))}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No pieces yet. Add a piece or load the sample project.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ===================== PREVIEW PANE ===================== */}
      <div className={`print-show space-y-4 md:space-y-6 ${view === "edit" ? "hidden md:block" : ""}`}>
        <div className="print-only mb-4">
          <h2 className="text-xl font-bold">Pipe Cut Plan — Aviore.space</h2>
          <p className="text-sm">
            Pipe length {fmt(stock)} {unitLabel} · Cut width (kerf) {fmt(k)} {unitLabel}
          </p>
        </div>

        <div className="kpi-grid hidden grid-cols-2 gap-3 md:grid lg:grid-cols-4" aria-live="polite">
          {[
            { label: "Pipes Needed", value: String(result.bars.length) },
            { label: "Efficiency", value: `${result.efficiency.toFixed(1)}%` },
            { label: "Waste", value: `${result.waste.toFixed(1)}%` },
            { label: "Total Offcut", value: `${fmt(totalOffcut)} ${unitLabel}` },
          ].map((kpi) => (
            <div key={kpi.label} className="print-card rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm text-slate-600">{kpi.label}</p>
              <p className="tabular mt-1 text-xl font-bold text-slate-900 sm:text-2xl">{kpi.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 md:hidden">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">Total offcut</p>
            <p className="tabular text-sm font-bold text-slate-900">{fmt(totalOffcut)} {unitLabel}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">Pieces cut</p>
            <p className="tabular text-sm font-bold text-slate-900">{result.piecesPlaced}</p>
          </div>
        </div>

        {result.unplacedItems.length > 0 && (
          <div role="alert" className="print-card rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 md:p-4">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Some pieces could not be placed
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-xs md:text-sm">
              {result.unplacedItems.map((up) => (
                <li key={up.itemId}>
                  {up.count}× {up.label} ({fmt(up.length)} {unitLabel}): {up.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="no-print grid grid-cols-2 gap-2 md:flex md:flex-wrap">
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
        </div>
        {shareNote && (
          <p role="status" className="no-print text-sm font-medium text-amber-800">
            {shareNote}
          </p>
        )}

        {result.bars.length === 0 ? (
          <div className="no-print rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Add pieces with a length to see how to cut your pipes.
          </div>
        ) : (
          <div id="bar-diagrams" className="scroll-mt-24 space-y-3">
            <div className="no-print flex items-center gap-2">
              <SheetSelector count={result.bars.length} active={active} onChange={setActiveBar} noun="Pipe" />
              <ZoomToggle zoom={zoom} onChange={setZoom} detail={300} />
            </div>
            <div className="space-y-3 md:space-y-4">
              {result.bars.map((bar) => (
                <figure
                  key={bar.index}
                  className={`sheet-fig print-card rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm sm:p-4 ${bar.index === active ? "" : "hidden md:block"}`}
                >
                  <figcaption className="mb-2 flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">
                        Pipe {bar.index} of {result.bars.length}
                      </span>
                      <span className="tabular block text-xs text-slate-600">
                        {bar.cuts.length} cuts · offcut {fmt(bar.leftover)} {unitLabel}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewer(bar.index)}
                      aria-label={`Open pipe ${bar.index} full screen`}
                      className="no-print inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-teal-700"
                    >
                      <Maximize2 className="h-4 w-4" aria-hidden="true" /> Full screen
                    </button>
                  </figcaption>
                  <ZoomFrame zoom={zoom} detail={300}>
                    <BarDiagram bar={bar} stock={result.stockLength} unit={u} colorIndex={colorIndex} />
                  </ZoomFrame>
                  <ol className="tabular mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700 md:text-sm">
                    {bar.cuts.map((c, ci) => (
                      <li key={ci} className="whitespace-nowrap">
                        <span className="text-slate-400">{ci + 1}.</span> {c.label || "Piece"} <strong>{fmt(c.length)}</strong>
                      </li>
                    ))}
                  </ol>
                </figure>
              ))}
            </div>
          </div>
        )}
      </div>

      <ZoomableModal open={viewer !== null} title={`Pipe ${viewer ?? ""} of ${result.bars.length}`} onClose={() => setViewer(null)} initialStep={3}>
        {viewer !== null && result.bars[viewer - 1] && (
          <BarDiagram bar={result.bars[viewer - 1]} stock={result.stockLength} unit={u} colorIndex={colorIndex} />
        )}
      </ZoomableModal>

      {viewer === null && <BottomModeBar view={view} onViewChange={setView} editLabel="Edit Cut List" previewLabel="Pipes" />}
    </section>
  );
}
