# Notes for anyone working on this repo (people and AI assistants)

This is a small Next.js project with three browser-only calculators. Read this first, it will save you time.

## Before you change anything

- This project uses a recent Next.js with Cache Components turned on. Some APIs differ from older versions. If you are unsure about a Next.js feature, check the docs inside `node_modules/next/dist/docs/` rather than guessing.
- Run `npm run lint` and `npm run build` before you push. Both should finish with no errors.

## Ground rules

1. **Keep pages as server components.** `page.tsx` files export the SEO metadata and the JSON-LD data. Anything interactive goes in a client component under `src/components/`.
2. **No backend.** Everything runs in the browser. Do not add API routes, databases or tracking.
3. **Read outside data safely.** Anything that comes from the `?s=` link or from local storage must pass through `src/lib/safeState.ts`. Do not call `JSON.parse` on it directly in a component.
4. **Never commit secrets.** There are no private keys in this repo. The Web3Forms key in `FeedbackWidget.tsx` is public by design. Do not add `.env` files with real secrets.
5. **Phones come first.** Check every change at 360 px wide before checking desktop. Keep tap targets at least 40 px tall and keep text inputs at 16 px so iOS does not zoom in.
6. **Keep the dependencies short.** Only Next.js, React, `lucide-react` and `@vercel/analytics` are used. Think twice before adding more.

## Where things live

- Packing algorithms: `src/lib/cutOptimizer.ts` (pure functions, no browser code).
- Input checking: `src/lib/safeState.ts`.
- Tool screens: `src/components/SheetCutCalculator.tsx`, `LinearCutCalculator.tsx`, `RoomSpaceCalculator.tsx`.
- Security headers: `next.config.ts`.

## Limits worth knowing

- At most 250 pieces are expanded in the sheet and linear tools. This protects slow phones.
- Share links longer than about 7000 characters are refused, because some servers reject them.
- The print layout hides the header, footer and form inputs and only prints the summary and diagrams. Check it if you change the layout.
