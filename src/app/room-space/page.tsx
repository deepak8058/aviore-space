import { MobileCollapse } from "@/components/MobileTools";
import type { Metadata } from "next";
import RoomSpaceCalculator from "@/components/RoomSpaceCalculator";

const TITLE = "Room & Storage Unit Size Calculator — Visual 2D Space Planner | Aviore.space";
const DESCRIPTION =
  "Free visual space planner: enter your room or storage unit size, add beds, sofas, desks and boxes, and see a scaled 2D floor layout with live occupied vs. free floor area. Runs 100% in your browser.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "room size calculator",
    "storage unit size calculator",
    "furniture layout planner",
    "2D floor planner",
    "will it fit calculator",
    "storage unit planner",
  ],
  alternates: { canonical: "/room-space" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://aviore.space/room-space",
    type: "website",
    siteName: "Aviore.space",
  },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Room & Storage Space Planner",
  url: "https://aviore.space/room-space",
  description: DESCRIPTION,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (web browser)",
  browserRequirements: "Requires JavaScript",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@type": "Organization", name: "Aviore.space", url: "https://aviore.space" },
};

export default function RoomSpacePage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-2 md:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="no-print max-w-3xl md:mb-8">
        <h1 className="sr-only text-xl font-bold tracking-tight md:not-sr-only md:text-4xl">
          Room &amp; Storage Fit Planner
        </h1>
        <p className="mt-3 hidden text-lg text-slate-600 md:block">
          Find out whether your furniture or boxes fit before moving day. Set the room or
          storage unit size, add items, and see the floor fill up to scale.
        </p>
      </div>

      <RoomSpaceCalculator />

      <MobileCollapse title="Read the guide">
      <article className="seo-guide rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2>How to plan a room or storage unit layout</h2>
        <p>
          Before you rent a storage unit, buy a sofa or rearrange a bedroom, a scaled
          floor plan answers the question that a tape measure only half answers: does
          everything fit at the same time? This planner draws your room to scale and
          lets you drop in furniture footprints, then reports how much of the floor is
          occupied and how much is free.
        </p>

        <h3>Measure the footprint, not the volume</h3>
        <p>
          The planner works on floor area. For furniture, measure the widest width and
          the deepest length including legs and cushions. For storage, stacking boxes
          multiplies capacity, so use a box footprint and remember that tall stacks
          need stable bases. Presets use common sizes: a queen bed is about 5 × 6.7 ft
          (152 × 203 cm) and a king bed about 6.3 × 6.7 ft (193 × 203 cm).
        </p>

        <h3>Leave room to move</h3>
        <ul>
          <li>Keep about 30 in (75 cm) clear for walkways and 18 in (45 cm) in front of seating.</li>
          <li>Leave space to open doors, wardrobes and drawers fully.</li>
          <li>For storage units, keep a central aisle so you can reach the back boxes.</li>
          <li>Aim for 25 to 40% free floor in a living space; storage units can run much tighter.</li>
        </ul>

        <h3>Using the planner</h3>
        <p>
          Click a preset to place it in the first free spot, or add a Custom Item with
          your own dimensions. Drag items to reposition them, nudge with the arrow
          buttons, rotate by 90°, or press Auto-arrange to repack everything from the
          largest piece down. Items that overlap or cross a wall turn red. Use Copy
          Share Link to send the layout to a mover or family member, and Print to save
          a PDF. Everything runs locally in your browser.
        </p>
      </article>
      </MobileCollapse>
    </main>
  );
}
