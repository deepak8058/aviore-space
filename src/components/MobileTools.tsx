"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Minus, Plus, X } from "lucide-react";

export type Zoom = "fit" | "detail";
export type MobileView = "edit" | "preview";

/** Fit Screen vs N% Detail switch for SVG diagrams. */
export function ZoomToggle({
  zoom,
  onChange,
  detail = 150,
}: {
  zoom: Zoom;
  onChange: (z: Zoom) => void;
  detail?: number;
}) {
  const options: Array<{ value: Zoom; label: string }> = [
    { value: "fit", label: "Fit" },
    { value: "detail", label: `${detail}%` },
  ];
  return (
    <div
      role="group"
      aria-label="Diagram zoom"
      className="no-print inline-flex shrink-0 overflow-hidden rounded-full border border-slate-300 bg-white text-xs font-semibold"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={zoom === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-[40px] px-3.5 ${zoom === o.value ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Horizontally scrolling pill tabs for switching between sheets / pipes (phones). */
export function SheetSelector({
  count,
  active,
  onChange,
  noun = "Sheet",
}: {
  count: number;
  active: number;
  onChange: (index: number) => void;
  noun?: string;
}) {
  if (count < 2) return <div className="flex-1 md:hidden" />;
  return (
    <div
      role="tablist"
      aria-label={`${noun} selector`}
      className="no-print flex min-w-0 flex-1 gap-2 overflow-x-auto md:hidden"
      style={{ scrollbarWidth: "none" }}
    >
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="tab"
          aria-selected={active === n}
          onClick={() => onChange(n)}
          className={`min-h-[40px] shrink-0 rounded-full border px-3.5 text-xs font-semibold ${
            active === n
              ? "border-teal-700 bg-teal-700 text-white"
              : "border-slate-300 bg-white text-slate-700 hover:border-teal-700"
          }`}
        >
          {noun} {n}
        </button>
      ))}
    </div>
  );
}

/** Scroll container that shows an SVG at 100% width or zoomed for detail. */
export function ZoomFrame({
  zoom,
  children,
  detail = 150,
}: {
  zoom: Zoom;
  children: ReactNode;
  detail?: number;
}) {
  return (
    <div className="overflow-x-auto overscroll-x-contain rounded-lg">
      <div className="svg-zoom" style={{ width: zoom === "detail" ? `${detail}%` : "100%", minWidth: "100%" }}>
        {children}
      </div>
    </div>
  );
}

/** Slim, always-visible live stats strip under the header (phones only). */
export function LiveStatsBar({ stats }: { stats: Array<{ label: string; value: string }> }) {
  return (
    <div
      className="no-print sticky top-12 z-20 -mx-4 border-b border-slate-200 bg-white/95 px-4 py-1.5 backdrop-blur md:hidden"
      aria-live="polite"
    >
      <div className="tabular flex items-center justify-between gap-2 text-xs">
        {stats.map((s) => (
          <div key={s.label} className="flex min-w-0 items-baseline gap-1.5">
            <span className="font-medium text-slate-500">{s.label}</span>
            <span className="whitespace-nowrap text-sm font-bold text-slate-900">{s.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Fixed bottom Edit | Diagram switch, in thumb reach (phones only). */
export function BottomModeBar({
  view,
  onViewChange,
  editLabel = "Edit Parts",
  previewLabel = "Diagram",
}: {
  view: MobileView;
  onViewChange: (v: MobileView) => void;
  editLabel?: string;
  previewLabel?: string;
}) {
  const opts: Array<{ value: MobileView; label: string }> = [
    { value: "edit", label: editLabel },
    { value: "preview", label: previewLabel },
  ];
  return (
    <div
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 pt-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)] backdrop-blur md:hidden"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <div role="group" aria-label="View" className="mx-auto grid max-w-md grid-cols-2 gap-1 rounded-full bg-slate-100 p-1">
        {opts.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={view === o.value}
            onClick={() => {
              onViewChange(o.value);
              window.scrollTo(0, 0);
            }}
            className={`min-h-[40px] rounded-full text-sm font-semibold ${
              view === o.value ? "bg-teal-700 text-white shadow-sm" : "text-slate-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** − / qty / + stepper so quantities can change without opening the keyboard. */
export function QtyStepper({
  value,
  onChange,
  label,
  max = 250,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  max?: number;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(0, Math.floor(Number.isFinite(v) ? v : 0))));
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 items-center overflow-hidden rounded-lg border border-slate-300 bg-white">
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={value <= 0}
        onClick={() => set(value - 1)}
        className="inline-flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        aria-label={label}
        value={value}
        onChange={(e) => set(parseFloat(e.target.value))}
        className="tabular h-10 w-12 border-x border-slate-200 bg-white text-center text-base focus:outline-none"
      />
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={value >= max}
        onClick={() => set(value + 1)}
        className="inline-flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6];

function ViewerInner({
  title,
  onClose,
  initialStep,
  children,
}: {
  title: string;
  onClose: () => void;
  initialStep: number;
  children: ReactNode;
}) {
  const [step, setStep] = useState(initialStep);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="no-print fixed inset-0 z-[60] flex flex-col bg-white">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 px-3">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{title}</p>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={step === 0}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="tabular w-12 text-center text-xs font-semibold text-slate-700">{Math.round(ZOOM_STEPS[step] * 100)}%</span>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={step === ZOOM_STEPS.length - 1}
          onClick={() => setStep((s) => Math.min(ZOOM_STEPS.length - 1, s + 1))}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Close full-screen diagram"
          onClick={onClose}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-2">
        <div style={{ width: `${ZOOM_STEPS[step] * 100}%`, minWidth: "100%" }} className="rounded-lg bg-white p-1">
          {children}
        </div>
      </div>
    </div>
  );
}

/** Full-screen diagram viewer with zoom buttons (pinch also works). */
export function ZoomableModal({
  open,
  title,
  onClose,
  initialStep = 2,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Index into the zoom steps (0=100%, 1=150%, 2=200%, 3=300%, 4=400%). */
  initialStep?: number;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <ViewerInner title={title} onClose={onClose} initialStep={initialStep}>
      {children}
    </ViewerInner>
  );
}

/** Shows a toggle button on phones and always shows the content on desktop. */
export function MobileCollapse({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-8 md:mt-16">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="no-print flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 text-left text-sm font-semibold text-slate-800 md:hidden"
      >
        {title}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div className={`${open ? "mt-3 block" : "hidden"} md:mt-0 md:block`}>{children}</div>
    </div>
  );
}
