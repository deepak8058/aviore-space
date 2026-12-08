"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Sheet Cut" },
  { href: "/linear-cut", label: "Pipe Cut" },
  { href: "/room-space", label: "Room Fit" },
];

/** Compact segmented pill switcher that lives in the app header. */
export default function NavTabs() {
  const pathname = usePathname() || "/";
  return (
    <nav aria-label="Tools" className="min-w-0">
      <ul className="flex items-center rounded-full bg-slate-100 p-0.5 text-xs font-semibold sm:text-sm">
        {TABS.map((t) => {
          const active = t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex h-10 items-center whitespace-nowrap rounded-full px-2 transition-colors before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:px-4 ${
                  active ? "bg-teal-700 text-white shadow-sm" : "text-slate-700 hover:text-teal-800"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
