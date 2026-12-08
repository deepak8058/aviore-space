import type { MetadataRoute } from "next";

const BASE = "https://aviore.space";
// Update this date when the tools change meaningfully.
const LAST_UPDATED = "2026-12-05";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE}/`, lastModified: LAST_UPDATED, changeFrequency: "monthly", priority: 1 },
    { url: `${BASE}/linear-cut`, lastModified: LAST_UPDATED, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/room-space`, lastModified: LAST_UPDATED, changeFrequency: "monthly", priority: 0.8 },
  ];
}
