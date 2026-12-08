# Aviore.space

Free, private calculators for people who cut things and fit things into rooms. Everything runs in your browser. There is no server, no account and no database, so your measurements never leave your device.

**Live site:** https://aviore.space

## What's inside

| Tool | Route | What it does |
| --- | --- | --- |
| 2D Sheet Cut | `/` | Lays out parts on plywood, MDF, glass or acrylic sheets with the least waste. Handles saw kerf, grain direction, edge banding, and shows the leftover offcuts. |
| Pipe Cut | `/linear-cut` | Plans pipe cutting: tells you how many pipes to buy and where to cut each one. Also works for steel bars, aluminium profiles and lumber. |
| Room & Storage Fit | `/room-space` | Drag furniture, boxes, doors and pillars around a scaled floor plan and see how much free space is left. Download the plan as an image. |

Every tool can save your work automatically in the browser, share a project through a link, and print a clean PDF.

## Running it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

Before pushing changes, run:

```bash
npm run lint
npm run build
```

## How the code is organised

```
src/
  app/
    layout.tsx            site header, footer, analytics
    page.tsx              2D sheet cut page (SEO text + calculator)
    linear-cut/page.tsx   linear cut page
    room-space/page.tsx   room planner page
    sitemap.ts, robots.ts search engine files
  components/
    SheetCutCalculator.tsx
    LinearCutCalculator.tsx
    RoomSpaceCalculator.tsx
    FeedbackWidget.tsx    feedback form (sends through Web3Forms)
    NavTabs.tsx, MobileTools.tsx
  lib/
    cutOptimizer.ts       the packing algorithms (pure TypeScript)
    safeState.ts          checks anything read from a link or local storage
next.config.ts            security headers and build settings
```

A few rules the project follows:

- Pages (`page.tsx`) stay server components so they can set SEO metadata. All interactive pieces live in `src/components` as client components.
- Anything coming from a share link or saved data goes through `safeState.ts` first. It strips HTML, limits numbers and caps the number of pieces, so a bad link cannot break the page.
- Layouts are designed for phones first (360 to 430 px wide), then widened for desktop.

## Feedback form

The feedback button sends messages to `contact@aviore.space` using [Web3Forms](https://web3forms.com). The access key in `FeedbackWidget.tsx` is meant to be public. To limit abuse, restrict that key to the `aviore.space` domain in the Web3Forms dashboard.

## Deploying

The project is set up for [Vercel](https://vercel.com). Import the repository, keep the default settings, and add the `aviore.space` domain. No environment variables are needed. Turn on Web Analytics in the Vercel project settings if you want visit stats.

## Privacy

Calculations happen on your device. The only data stored is your own project, in your browser's local storage. If you send feedback, the message and the optional email address you typed go to Web3Forms and then to our inbox, and nowhere else.

## Contact

Questions, bugs or a calculator you'd like to see: contact@aviore.space
