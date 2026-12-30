#!/usr/bin/env node
/**
 * Resumable 4-ATS live snapshot builder (Greenhouse + Ashby + Lever + SmartRecruiters).
 * Reads verified_multi_ats_sources.json, deduplicates overlapping companies (keeping higher count),
 * fetches full job descriptions across all 4 official zero-key APIs, and writes data/live-jobs-index.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchGreenhouseJobs,
  formatEasternTime,
} from "../src/lib/greenhouse.ts";
import { fetchAshbyJobs } from "../src/lib/sources/ashby.ts";
import { fetchLeverJobs } from "../src/lib/sources/lever.ts";
import { fetchSmartRecruitersJobs } from "../src/lib/sources/smartrecruiters.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(
  APP_DIR,
  "data",
  "verified_multi_ats_sources.json",
);
const DATA_DIR = path.join(APP_DIR, "data");
const CACHE_DIR = path.join(DATA_DIR, "raw-cache");
const OUT_PATH = path.join(APP_DIR, "public", "data", "live-jobs-index.json");

const MAX_RETRIES = 3;
const FORCE_REFRESH = process.argv.includes("--force");
const CACHE_TTL_MS = 30 * 60 * 1000;

const ATS_META = {
  greenhouse: { label: "Greenhouse", concurrency: 8, fetcher: fetchGreenhouseJobs },
  ashby: { label: "Ashby", concurrency: 10, fetcher: fetchAshbyJobs },
  lever: { label: "Lever", concurrency: 6, fetcher: fetchLeverJobs },
  smartrecruiters: {
    label: "SmartRecruiters",
    concurrency: 3,
    fetcher: fetchSmartRecruitersJobs,
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next()),
  );
  return results;
}

function loadDeduplicatedTargets() {
  const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const byCompany = new Map();

  for (const atsId of ["greenhouse", "ashby", "lever", "smartrecruiters"]) {
    const list = Array.isArray(raw[atsId]) ? raw[atsId] : [];
    for (const item of list) {
      const key = String(item.name || item.token)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      const candidate = {
        atsId,
        atsLabel: ATS_META[atsId].label,
        token: item.token,
        name: item.name,
        expectedCount: item.count || 0,
      };
      const existing = byCompany.get(key);
      if (!existing || candidate.expectedCount > existing.expectedCount) {
        byCompany.set(key, candidate);
      }
    }
  }

  const grouped = {
    greenhouse: [],
    ashby: [],
    lever: [],
    smartrecruiters: [],
  };
  for (const target of byCompany.values()) {
    grouped[target.atsId].push(target);
  }
  return grouped;
}

async function fetchBoardWithRetry(target) {
  const cacheFile = path.join(
    CACHE_DIR,
    `${target.atsId}__${target.token}.json`,
  );

  if (!FORCE_REFRESH && fs.existsSync(cacheFile)) {
    const stat = fs.statSync(cacheFile);
    if (Date.now() - stat.mtimeMs < CACHE_TTL_MS) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      return {
        summary: {
          token: target.token,
          company: target.name,
          ats: target.atsLabel,
          count: cached.length,
          ok: true,
        },
        atsId: target.atsId,
        jobs: cached,
        fromCache: true,
      };
    }
  }

  const fetcher = ATS_META[target.atsId].fetcher;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const jobs = await fetcher(target.token, {
        company: target.name,
        timeoutMs: 45_000,
      });
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(jobs), "utf8");
      return {
        summary: {
          token: target.token,
          company: target.name,
          ats: target.atsLabel,
          count: jobs.length,
          ok: true,
        },
        atsId: target.atsId,
        jobs,
        fromCache: false,
      };
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await sleep(750 * attempt);
      }
    }
  }

  return {
    summary: {
      token: target.token,
      company: target.name,
      ats: target.atsLabel,
      count: 0,
      ok: false,
      error: lastErr instanceof Error ? lastErr.message : String(lastErr),
    },
    atsId: target.atsId,
    jobs: [],
    fromCache: false,
  };
}

export async function buildLiveIndex() {
  const startedAt = Date.now();
  const grouped = loadDeduplicatedTargets();
  const totalTargets =
    grouped.greenhouse.length +
    grouped.ashby.length +
    grouped.lever.length +
    grouped.smartrecruiters.length;

  console.log(
    `[ingest] Starting live 4-ATS fetch for ${totalTargets} deduplicated boards (GH=${grouped.greenhouse.length}, Ashby=${grouped.ashby.length}, Lever=${grouped.lever.length}, SR=${grouped.smartrecruiters.length}, force=${FORCE_REFRESH})...`,
  );

  let completed = 0;

  // Run all 4 ATS pools concurrently with per-ATS polite concurrency limits
  const poolResults = await Promise.all(
    ["greenhouse", "ashby", "lever", "smartrecruiters"].map((atsId) =>
      runPool(grouped[atsId], ATS_META[atsId].concurrency, async (target) => {
        const res = await fetchBoardWithRetry(target);
        completed += 1;
        const tag = res.summary.ok
          ? res.fromCache
            ? "CACHE"
            : "LIVE "
          : "FAIL ";
        console.log(
          `[${String(completed).padStart(3, "0")}/${totalTargets}] ${tag} [${target.atsLabel.padEnd(15)}] ${target.name} (${target.token}): ${res.summary.count} jobs${res.summary.error ? ` — ${res.summary.error}` : ""}`,
        );
        return res;
      }),
    ),
  );

  const flatResults = poolResults.flat();
  const allJobs = [];
  const summaries = [];
  const sourceStats = {
    greenhouse: { id: "greenhouse", label: "Greenhouse", boards: 0, jobs: 0 },
    ashby: { id: "ashby", label: "Ashby", boards: 0, jobs: 0 },
    lever: { id: "lever", label: "Lever", boards: 0, jobs: 0 },
    smartrecruiters: {
      id: "smartrecruiters",
      label: "SmartRecruiters",
      boards: 0,
      jobs: 0,
    },
  };

  let successfulBoards = 0;
  for (const r of flatResults) {
    summaries.push(r.summary);
    if (r.summary.ok) {
      successfulBoards += 1;
      sourceStats[r.atsId].boards += 1;
      sourceStats[r.atsId].jobs += r.jobs.length;
    }
    for (const job of r.jobs) {
      allJobs.push(job);
    }
  }

  const now = new Date();
  const indexPayload = {
    version: 2,
    fetchedAtUtc: now.toISOString(),
    fetchedAtEt: formatEasternTime(now),
    totalBoards: totalTargets,
    successfulBoards,
    totalJobs: allJobs.length,
    sources: [
      sourceStats.greenhouse,
      sourceStats.ashby,
      sourceStats.lever,
      sourceStats.smartrecruiters,
    ],
    boards: summaries,
    jobs: allJobs,
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(indexPayload), "utf8");

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
  const sizeMb = (fs.statSync(OUT_PATH).size / (1024 * 1024)).toFixed(2);
  console.log(
    `[ingest] Done in ${elapsedSec}s: ${successfulBoards}/${totalTargets} boards, ${allJobs.length} jobs -> ${OUT_PATH} (${sizeMb} MB) @ ${indexPayload.fetchedAtEt}`,
  );
  console.log("[ingest] Per-ATS breakdown:", JSON.stringify(indexPayload.sources));
  return indexPayload;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  buildLiveIndex().catch((err) => {
    console.error("[ingest] Fatal error:", err);
    process.exit(1);
  });
}
