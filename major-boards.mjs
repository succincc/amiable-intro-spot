#!/usr/bin/env node
// major-boards.mjs — RETIRED as a runner (30 Nov 2026, docs/BOARDS.md).
//
// It read LinkedIn, Indeed and ZipRecruiter search pages in a browser with
// a stealth script, signed in to each person's board account with their
// saved password or synced cookies, and saved what it found. Each of those
// boards forbids bots, scraping and automated use of an account, so running
// it is not permitted. Only its two pure helpers are kept, for the checks
// that still read them; boardpass.mjs routes board postings instead.
//
// Portions adapted from billmal071/job-agent (Copyright (c) 2025 Malachy Williams, MIT License).

import { guardLogs } from "./quiet.mjs";
import { BOARD_SELECTORS } from "./major-boards-selectors.mjs";

guardLogs();

/** Pure filter helper for board postings (exported for unit tests). */
export function filterBoardPostings(postings, cfg = {}) {
  const titles = (cfg.titles || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const excludeTitles = (cfg.exclude_titles || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const excludeCompanies = (cfg.exclude_companies || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean);
  const includeRemote = cfg.include_remote !== false;
  const seen = new Set();
  const kept = [];

  for (const p of postings) {
    const title = String(p?.title ?? "").trim();
    const company = String(p?.company ?? "").trim();
    const url = String(p?.url ?? "").trim();
    if (!title || !url) continue;

    const tl = title.toLowerCase();
    const cl = company.toLowerCase();
    if (excludeTitles.some((ex) => tl.includes(ex))) continue;
    if (excludeCompanies.some((ex) => cl && cl.includes(ex))) continue;
    if (!includeRemote && p.remote) continue;

    if (titles.length) {
      const matched = titles.some((want) => {
        const words = want.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
        return words.length > 0 && words.filter((w) => tl.includes(w)).length / words.length >= 0.5;
      });
      if (!matched) continue;
    }

    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(p);
  }
  return kept;
}

/** Build search URL for LinkedIn, Indeed, or ZipRecruiter. */
export function buildBoardSearchUrl(platform, { query, location = "", remote = false }) {
  const sel = BOARD_SELECTORS[platform];
  const params = new URLSearchParams();
  if (platform === "linkedin") {
    params.set("keywords", query);
    if (location) params.set("location", location);
    if (remote) params.set("f_WT", "2");
    params.set("f_TPR", "r604800"); // past 7 days
  } else if (platform === "indeed") {
    params.set("q", query);
    if (location) params.set("l", location);
    params.set("fromage", "7");
  } else if (platform === "ziprecruiter") {
    params.set("search", query);
    if (location) params.set("location", location);
    if (remote) params.set("remote", "1");
    params.set("days", "7");
  }
  return `${sel.searchUrl}?${params.toString()}`;
}

if (process.env.MAJOR_BOARDS_IMPORT_ONLY !== "1") {
  // Retired on 30 Nov 2026: this signed in to each person's LinkedIn,
  // Indeed and ZipRecruiter accounts with their saved password or cookies,
  // with a stealth script and humanised typing, and read the boards' search
  // pages. Every one of those boards forbids that (docs/BOARDS.md). Board
  // postings are now routed by boardpass.mjs, which opens no board page.
  console.log("major-boards: board search pages are no longer read and board accounts are never signed in to (docs/BOARDS.md); boardpass.mjs routes board postings instead");
}
