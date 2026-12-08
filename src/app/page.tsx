import { MobileCollapse } from "@/components/MobileTools";
import type { Metadata } from "next";
import SheetCutCalculator from "@/components/SheetCutCalculator";

const TITLE =
  "Free 2D Sheet Cut Optimizer — Plywood, Glass & Acrylic Cut List Calculator | Aviore.space";
const DESCRIPTION =
  "Free online cut list optimizer for plywood, MDF, glass and acrylic. Enter your parts, saw kerf and grain lock to get a minimum-waste cutting layout, sheet count, efficiency %, edge banding length and printable diagrams. Runs 100% in your browser.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "cut list optimizer",
    "plywood cutting calculator",
    "sheet cutting optimizer",
    "glass cut calculator",
    "kerf calculator",
    "edge banding calculator",
    "cutting layout generator",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://aviore.space/",
    type: "website",
    siteName: "Aviore.space",
  },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "2D Sheet Cut Optimizer",
  url: "https://aviore.space/",
  description: DESCRIPTION,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (web browser)",
  browserRequirements: "Requires JavaScript",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@type": "Organization", name: "Aviore.space", url: "https://aviore.space" },
};

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-2 md:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="no-print max-w-3xl md:mb-8">
        <h1 className="sr-only text-xl font-bold tracking-tight md:not-sr-only md:text-4xl">
          2D Sheet Cut Optimizer
        </h1>
        <p className="mt-3 hidden text-lg text-slate-600 md:block">
          Turn a cut list into a minimum-waste layout for plywood, MDF, glass and acrylic.
          Set your sheet size and blade kerf, list your parts, and get printable cutting
          diagrams in seconds.
        </p>
      </div>

      <SheetCutCalculator />

      <MobileCollapse title="Read the guide">
      <article className="seo-guide rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2>How to cut sheet material with less waste</h2>
        <p>
          A good cutting plan saves money on every project. Sheet goods such as plywood,
          melamine board, tempered glass and acrylic are sold in fixed sizes, so the way you
          arrange parts decides how many sheets you buy. This optimizer arranges your parts
          on standard sheets using a guillotine-style shelf layout, which keeps every cut
          edge-to-edge so a table saw, panel saw or glass cutter can actually make it.
        </p>

        <h3>What is saw kerf?</h3>
        <p>
          Kerf is the width of material removed by the blade. A typical table saw blade cuts
          a 3 mm (1/8 inch) slot, so two parts placed side by side need that extra gap
          between them. Ignore it on a sheet with many cuts and the final part will come up
          short. The calculator adds your kerf between every pair of neighbouring parts,
          both along each row and between rows. Scoring and snapping glass removes almost no
          material, so use the 0 (Glass Score) preset for glass and acrylic that you score
          and break.
        </p>

        <h3>Grain lock and rotation</h3>
        <p>
          Veneered plywood, solid-look laminates and brushed finishes have a visible grain
          or pattern direction. Tick Lock Grain on a part and the optimizer will never turn
          it 90°, so the grain on doors, drawer fronts and cabinet sides runs the way you
          intend. Leave it unticked for hidden parts such as backs and shelves, and the
          optimizer may rotate them to fill gaps. More unlocked parts almost always means
          fewer sheets.
        </p>

        <h3>Tips for minimizing waste</h3>
        <ul>
          <li>Group parts of similar thickness and material into a single plan.</li>
          <li>Unlock grain on every part where appearance does not matter.</li>
          <li>Check the offcuts: a large hatched area is reusable stock for the next job.</li>
          <li>Measure your real blade kerf with a test cut instead of guessing.</li>
          <li>Add a few millimetres to oversize parts you plan to trim after assembly.</li>
          <li>Use the edge banding toggles to see exactly how much tape you need to buy.</li>
        </ul>

        <h3>Reading your results</h3>
        <p>
          Efficiency is the share of purchased sheet area that ends up in finished parts;
          waste is whatever is left. Anything above 80% is a solid result for mixed
          cabinet work. Use Copy Share Link to send the exact plan to a colleague or
          cutting shop, and Print / Save Shop PDF to bring clean diagrams to the workshop.
          Everything runs locally in your browser, so your project data is never uploaded.
        </p>
      </article>
      </MobileCollapse>
    </main>
  );
}
