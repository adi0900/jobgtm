#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeRole,
  buildBenchmarkLeaderboard,
} from "../src/lib/analyzer.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_PATH = path.join(ROOT, "public", "data", "live-jobs-index.json");
const OUT_DIR = path.join(ROOT, "src", "data");
const OUT_PATH = path.join(OUT_DIR, "initial-state.json");

const index = JSON.parse(fs.readFileSync(INDEX_PATH, "utf8"));
const now = new Date(index.fetchedAtUtc || Date.now());
const leaderboard = buildBenchmarkLeaderboard(index, now);
const initialAnalysis = analyzeRole("Frontend Dev", index, now);

const presetQueries = [
  "Frontend Dev",
  "Product Designer",
  "Copywriter",
  "Video Editor",
  "Product Manager",
  "Junior Dev",
  "Junior Engineer",
  "AI / ML Engineer",
  "Recruiter",
  "QA Engineer",
  "Plumber",
  ...leaderboard.map((row) => row.normalizedRole),
];

const presets = {};
for (const q of presetQueries) {
  const key = q.trim().toLowerCase();
  if (!presets[key]) {
    presets[key] = analyzeRole(q, index, now);
  }
}

const initialState = {
  meta: {
    fetchedAtUtc: index.fetchedAtUtc,
    fetchedAtEt: index.fetchedAtEt,
    totalBoards: index.successfulBoards || index.totalBoards,
    totalJobs: index.totalJobs,
    sources: index.sources || [],
  },
  boards: (index.boards || [])
    .filter((b) => b.ok)
    .map((b) => ({ token: b.token, company: b.company, count: b.count }))
    .sort((a, b) => b.count - a.count),
  initialAnalysis,
  leaderboard,
  presets,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(initialState), "utf8");
const kb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
console.log(
  `Built src/data/initial-state.json (${kb} KB, ${Object.keys(presets).length} presets, ${leaderboard.length} benchmark rows)`,
);
