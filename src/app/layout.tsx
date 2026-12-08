import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/react";
import { Ruler } from "lucide-react";
import FeedbackWidget, { FeedbackFooterLink, FeedbackHeaderButton } from "@/components/FeedbackWidget";
import NavTabs from "@/components/NavTabs";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://aviore.space"),
  title: {
    default: "Aviore.space — Free Cut Optimizers & Space Planners",
    template: "%s",
  },
  description:
    "Free, private, in-browser tools for woodworkers, fabricators and movers: 2D sheet cut optimizer, 1D linear cut calculator and a room & storage space planner.",
  applicationName: "Aviore.space",
  openGraph: {
    type: "website",
    siteName: "Aviore.space",
    url: "https://aviore.space",
  },
  twitter: { card: "summary" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900 antialiased">
        <header className="site-nav sticky top-0 z-40 h-12 border-b border-slate-200 bg-white/95 backdrop-blur md:h-14">
          <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-1 px-3 md:gap-2 md:px-4">
            <Link href="/" aria-label="Aviore.space home" className="flex shrink-0 items-center gap-2 font-bold tracking-tight text-slate-900">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white md:h-8 md:w-8">
                <Ruler className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="hidden min-[430px]:inline">Aviore.space</span>
            </Link>
            <div className="flex min-w-0 items-center gap-1">
              <NavTabs />
              <span className="hidden min-[360px]:inline-flex md:hidden">
                <FeedbackHeaderButton />
              </span>
            </div>
          </div>
        </header>

        <div className="flex-1">{children}</div>

        <footer className="site-footer mt-16 border-t border-slate-200 bg-white pb-20 md:pb-0">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-slate-600 md:flex-row md:items-center md:justify-between">
            <p>100% Free &amp; Private — All calculations run locally in your browser.</p>
            <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <li>
                <a
                  href="mailto:contact@aviore.space"
                  className="inline-flex min-h-[44px] items-center font-medium text-teal-800 underline underline-offset-2 hover:text-teal-900"
                >
                  contact@aviore.space
                </a>
              </li>
              <li>
                <FeedbackFooterLink />
              </li>
              <li>
                <a
                  href="https://aviore.space"
                  className="inline-flex min-h-[44px] items-center font-medium text-teal-800 underline underline-offset-2 hover:text-teal-900"
                >
                  Focus Clock · aviore.space
                </a>
              </li>
            </ul>
          </div>
        </footer>

        <FeedbackWidget />
        <Analytics />
      </body>
    </html>
  );
}
