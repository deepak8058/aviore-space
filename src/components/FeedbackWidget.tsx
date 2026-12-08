"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, Mail, MessageSquare, Star, X } from "lucide-react";

const OPEN_EVENT = "aviore:open-feedback";
const STORAGE_KEY = "aviore:feedback:last";
const COOLDOWN_KEY = "aviore:feedback:cooldown";
const COOLDOWN_MS = 60_000;
const MAX_MESSAGE = 1000;
const CONTACT = "contact@aviore.space";
const WEB3FORMS_URL = "https://api.web3forms.com/submit";
// Web3Forms access keys are designed to be public (they only allow sending to the
// address registered for the key), so it is safe to ship in client code.
const ACCESS_KEY = "3237d943-96d1-4d08-a195-4df781f98616";

const CATEGORIES = ["Request Feature", "Report Bug", "General Feedback"] as const;
type Category = (typeof CATEGORIES)[number];
type Status = "idle" | "sending" | "success" | "error";

/** Compact icon button for the phone header. */
export function FeedbackHeaderButton() {
  return (
    <button
      type="button"
      aria-label="Send feedback"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 md:hidden"
    >
      <MessageSquare className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

/** Footer link that opens the feedback modal. */
export function FeedbackFooterLink() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      className="inline-flex min-h-[44px] items-center font-medium text-teal-800 underline underline-offset-2 hover:text-teal-900"
    >
      Feedback / Request a Tool
    </button>
  );
}

export default function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [category, setCategory] = useState<Category>("General Feedback");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [honeypot, setHoneypot] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [errorText, setErrorText] = useState("");
  const [copied, setCopied] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstFieldRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => setOpen(false), []);

  const readCooldown = useCallback((): number => {
    try {
      const last = parseInt(window.localStorage.getItem(COOLDOWN_KEY) || "0", 10);
      if (!Number.isFinite(last)) return 0;
      return Math.max(0, Math.ceil((last + COOLDOWN_MS - Date.now()) / 1000));
    } catch {
      return 0;
    }
  }, []);

  // Keep the 60-second anti-spam countdown fresh while the modal is open.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from localStorage when the modal opens
    setCooldownLeft(readCooldown());
    const t = window.setInterval(() => setCooldownLeft(readCooldown()), 1000);
    return () => window.clearInterval(t);
  }, [open, readCooldown]);

  const openModal = useCallback(() => {
    setStatus((s) => (s === "success" ? "idle" : s === "sending" ? s : "idle"));
    setOpen(true);
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, openModal);
    return () => window.removeEventListener(OPEN_EVENT, openModal);
  }, [openModal]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "Tab" && dialogRef.current) {
        const nodes = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const list = Array.from(nodes).filter(
          (n) => !n.hasAttribute("disabled") && n.getAttribute("aria-hidden") !== "true" && n.tabIndex !== -1
        );
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const t = window.setTimeout(() => firstFieldRef.current?.focus(), 30);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(t);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  const pageUrl = () => {
    try {
      return window.location.href;
    } catch {
      return "";
    }
  };

  const buildText = () =>
    [
      "Aviore.space feedback",
      `Category: ${category}`,
      `Rating: ${rating > 0 ? `${rating}/5` : "not given"}`,
      `Reply-to email: ${email.trim() || "not given"}`,
      `Page: ${pageUrl()}`,
      "",
      "Message:",
      message.trim() || "(none)",
    ].join("\n");

  const mailtoHref = () =>
    `mailto:${CONTACT}?subject=${encodeURIComponent(`Aviore.space Feedback: ${category}${rating > 0 ? ` (${rating}/5)` : ""}`)}&body=${encodeURIComponent(buildText().slice(0, 1800))}`;

  const canSubmit = (rating > 0 || message.trim().length > 0) && status !== "sending" && cooldownLeft === 0;

  const copyText = async () => {
    const text = buildText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        window.prompt("Copy your feedback:", text);
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailError("Please enter a valid email address, or leave it blank.");
      return;
    }
    setEmailError("");

    // Bots tick the hidden checkbox; pretend success and drop it.
    if (honeypot) {
      setStatus("success");
      return;
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setErrorText("You appear to be offline.");
      setStatus("error");
      return;
    }

    // 60-second cooldown (stored locally) to block duplicate / spam submissions.
    const wait = readCooldown();
    if (wait > 0) {
      setCooldownLeft(wait);
      return;
    }
    try {
      window.localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    } catch {
      /* storage may be unavailable */
    }
    setCooldownLeft(Math.ceil(COOLDOWN_MS / 1000));

    setStatus("sending");
    setErrorText("");
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);
      const res = await fetch(WEB3FORMS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          access_key: ACCESS_KEY,
          subject: "Aviore.space Feedback",
          from_name: "Aviore.space User",
          ...(email.trim() ? { email: email.trim() } : {}),
          category,
          rating: rating > 0 ? `${rating}/5` : "not given",
          page: pageUrl(),
          botcheck: honeypot,
          message: message.trim().slice(0, MAX_MESSAGE) || "(no message, rating only)",
        }),
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      let ok = res.ok;
      let serverMessage = "";
      try {
        const data = (await res.json()) as { success?: boolean; message?: string };
        ok = ok && data.success !== false;
        serverMessage = data.message || "";
      } catch {
        /* non-JSON response: rely on HTTP status */
      }
      if (!ok) {
        try {
          window.localStorage.removeItem(COOLDOWN_KEY);
        } catch {
          /* ignore */
        }
        setCooldownLeft(0);
        setErrorText(serverMessage || "The message could not be sent.");
        setStatus("error");
        return;
      }
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ at: new Date().toISOString(), category, rating })
        );
      } catch {
        /* storage may be unavailable */
      }
      setStatus("success");
    } catch {
      try {
        window.localStorage.removeItem(COOLDOWN_KEY);
      } catch {
        /* ignore */
      }
      setCooldownLeft(0);
      setErrorText("We could not reach the server.");
      setStatus("error");
    }
  };

  const reset = () => {
    setRating(0);
    setHover(0);
    setCategory("General Feedback");
    setMessage("");
    setEmail("");
    setEmailError("");
    setErrorText("");
    setHoneypot(false);
    setStatus("idle");
  };

  const shown = hover || rating;
  const fieldCls =
    "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/30 md:text-sm";

  return (
    <div className="no-print">
      {!open && (
        <button
          type="button"
          onClick={openModal}
          className="fixed bottom-4 right-4 z-50 hidden h-12 items-center justify-center gap-2 rounded-full bg-slate-900 px-4 text-sm font-medium md:inline-flex text-white shadow-lg ring-1 ring-black/10 transition hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          aria-haspopup="dialog"
        >
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          <span>Feedback</span>
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl"
            style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="feedback-title" className="text-lg font-semibold">
                  {status === "success" ? "Thank you!" : "Feedback & feature requests"}
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {status === "success"
                    ? "Your message is on its way."
                    : "Tell us what to build or fix next. No account needed."}
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close feedback"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {status === "success" ? (
              <div className="mt-5 space-y-4">
                <div role="status" className="flex items-start gap-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-900">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p>Thank you! Sent directly to {CONTACT}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    close();
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-md bg-teal-700 px-5 text-sm font-medium text-white hover:bg-teal-800"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-5 space-y-5" noValidate>
                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-slate-700">How is Aviore.space working for you?</legend>
                  <div
                    role="radiogroup"
                    aria-label="Rating from 1 to 5 stars"
                    className="flex items-center gap-0.5"
                    onMouseLeave={() => setHover(0)}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={rating === n}
                        aria-label={`${n} star${n > 1 ? "s" : ""}`}
                        onMouseEnter={() => setHover(n)}
                        onClick={() => setRating(rating === n ? 0 : n)}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700"
                      >
                        <Star
                          className={`h-8 w-8 ${n <= shown ? "fill-amber-400 text-amber-500" : "text-slate-300"}`}
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                    <span className="ml-2 text-sm text-slate-500" aria-live="polite">
                      {rating > 0 ? `${rating}/5` : "Optional"}
                    </span>
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-slate-700">Category</legend>
                  <div role="radiogroup" aria-label="Feedback category" className="flex flex-wrap gap-2">
                    {CATEGORIES.map((c, i) => (
                      <button
                        key={c}
                        ref={i === 0 ? firstFieldRef : undefined}
                        type="button"
                        role="radio"
                        aria-checked={category === c}
                        onClick={() => setCategory(c)}
                        className={`min-h-[44px] rounded-full border px-4 text-sm font-medium ${
                          category === c
                            ? "border-teal-700 bg-teal-700 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:border-teal-700"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-700">
                    {category === "Request Feature"
                      ? "What should we build?"
                      : category === "Report Bug"
                        ? "What went wrong? Include sizes and settings"
                        : "Message"}
                  </span>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE))}
                    maxLength={MAX_MESSAGE}
                    rows={5}
                    className={fieldCls}
                    placeholder="Type here…"
                  />
                  <span className="mt-0.5 block text-right text-xs text-slate-400">{message.length}/{MAX_MESSAGE}</span>
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-700">Your email (optional, for a reply)</span>
                  <input
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailError("");
                    }}
                    autoComplete="email"
                    className={fieldCls}
                    placeholder="you@example.com"
                    aria-invalid={emailError ? true : undefined}
                    aria-describedby={emailError ? "feedback-email-error" : undefined}
                  />
                  {emailError && (
                    <span id="feedback-email-error" role="alert" className="mt-1 block text-xs text-red-700">
                      {emailError}
                    </span>
                  )}
                </label>

                {/* Honeypot (Web3Forms "botcheck"): hidden from people, tempting to bots. */}
                <input
                  type="checkbox"
                  name="botcheck"
                  className="hidden"
                  style={{ display: "none" }}
                  tabIndex={-1}
                  autoComplete="off"
                  checked={honeypot}
                  onChange={(e) => setHoneypot(e.target.checked)}
                />

                {status === "error" && (
                  <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    <p className="font-medium">{errorText || "Something went wrong."} Your message was not lost.</p>
                    <p className="mt-1">
                      Email it to{" "}
                      <a href={mailtoHref()} className="font-semibold underline underline-offset-2">
                        {CONTACT}
                      </a>{" "}
                      instead, or copy the text below and send it later.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <a
                        href={mailtoHref()}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber-400 bg-white px-4 text-sm font-medium text-amber-900"
                      >
                        <Mail className="h-4 w-4" aria-hidden="true" /> Open email app
                      </a>
                      <button
                        type="button"
                        onClick={copyText}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber-400 bg-white px-4 text-sm font-medium text-amber-900"
                      >
                        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                        {copied ? "Copied" : "Copy Feedback Text"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-teal-700 px-5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {cooldownLeft > 0 && status !== "sending" ? (
                      `Please wait ${cooldownLeft}s`
                    ) : status === "sending" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Sending…
                      </>
                    ) : status === "error" ? (
                      "Try again"
                    ) : (
                      "Send Feedback"
                    )}
                  </button>
                  <a
                    href={mailtoHref()}
                    className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-teal-800 underline underline-offset-2"
                  >
                    Or email {CONTACT}
                  </a>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
