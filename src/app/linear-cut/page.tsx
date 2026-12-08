import { MobileCollapse } from "@/components/MobileTools";
import type { Metadata } from "next";
import LinearCutCalculator from "@/components/LinearCutCalculator";

const TITLE =
  "1D Linear Cut Calculator — Pipe, Steel Bar & Lumber Cut Optimizer | Aviore.space";
const DESCRIPTION =
  "Free 1D cutting stock calculator for pipe, steel bar, aluminium extrusion and lumber. Enter stock length, saw kerf and your cut list to get the fewest bars, exact cut positions and leftover offcut per bar. Runs 100% in your browser.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "linear cut calculator",
    "pipe cutting optimizer",
    "steel bar cut list",
    "lumber cut optimizer",
    "1D cutting stock",
    "offcut calculator",
  ],
  alternates: { canonical: "/linear-cut" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://aviore.space/linear-cut",
    type: "website",
    siteName: "Aviore.space",
  },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "1D Linear Cut Calculator",
  url: "https://aviore.space/linear-cut",
  description: DESCRIPTION,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (web browser)",
  browserRequirements: "Requires JavaScript",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@type": "Organization", name: "Aviore.space", url: "https://aviore.space" },
};

export default function LinearCutPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-2 md:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="no-print max-w-3xl md:mb-8">
        <h1 className="sr-only text-xl font-bold tracking-tight md:not-sr-only md:text-4xl">
          Pipe Cut Calculator
        </h1>
        <p className="mt-3 hidden text-lg text-slate-600 md:block">
          Plan pipe cutting: enter the length of your standard pipe and the pieces you need. See how many pipes to buy and exactly where to cut each one. Also works for steel bars, aluminium profiles and lumber.
        </p>
      </div>

      <LinearCutCalculator />

      <MobileCollapse title="Read the guide">
      <article className="seo-guide rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2>How to cut bars, pipes and lumber with less scrap</h2>
        <p>
          Stock such as steel flat bar, copper pipe, aluminium profile and timber is sold
          in fixed lengths, commonly 2400 mm, 6000 mm, 8 ft (96 in) or 20 ft (240 in).
          The cutting stock problem asks how to get all your pieces out of the fewest
          bars. This calculator uses First-Fit Decreasing: pieces are sorted longest
          first, and each one goes into the first bar that still has room. It is fast,
          predictable and typically lands within a few percent of the optimum.
        </p>

        <h3>Account for kerf</h3>
        <p>
          Every cut removes material. A hacksaw, chop saw or abrasive wheel can take
          2 to 4 mm, and a pipe cutter wheel a little less. The calculator adds your
          kerf between each pair of neighbouring pieces on a bar, so the numbers you
          read off the diagram are the numbers you can mark and cut.
        </p>

        <h3>Reading the diagram</h3>
        <ul>
          <li>Each horizontal bar is one stock length drawn to scale.</li>
          <li>Coloured blocks are your pieces, labelled with their length.</li>
          <li>The hatched area at the end is the offcut you keep or discard.</li>
          <li>Long offcuts are worth saving for the next job.</li>
        </ul>

        <h3>Tips for reducing waste</h3>
        <ul>
          <li>Check whether a different stock length gives fewer bars: try 2400 mm and 6000 mm.</li>
          <li>Combine several jobs in one list so short pieces fill the gaps.</li>
          <li>Pieces longer than the stock bar are flagged, so you can split or reorder them.</li>
          <li>Measure your real kerf with a test cut instead of assuming.</li>
        </ul>
        <p>
          Use Copy Share Link to send the plan to a supplier or colleague, and Print to
          bring a clean cutting sheet to the workshop. Your data never leaves your browser.
        </p>
      </article>
      </MobileCollapse>
    </main>
  );
}
