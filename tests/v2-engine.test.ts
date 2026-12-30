import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_EXPLORER_FILTERS,
  hydrateCompactIndex,
  queryExplorerJobs,
  type CompactJobsIndexV2,
} from "../src/lib/compactIndex.ts";
import { resolveAndAnalyzeCompact } from "../src/lib/resolver.ts";
import { VERIFIED_BOARDS_MAP } from "../src/generated/verified-boards.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const COMPACT_PATH = path.join(ROOT, "public", "data", "jobs-compact.v2.json");

const compactRaw = JSON.parse(
  fs.readFileSync(COMPACT_PATH, "utf8"),
) as CompactJobsIndexV2;
const hydrated = hydrateCompactIndex(compactRaw);

test("Compact v2 index preserves exact 136 boards and 27,666 jobs", () => {
  assert.equal(hydrated.n, 27666);
  assert.equal(hydrated.boards.length, 136);
  assert.equal(VERIFIED_BOARDS_MAP.size, 136);
  assert.equal(VERIFIED_BOARDS_MAP.has("ashby:openai"), true);
  assert.equal(VERIFIED_BOARDS_MAP.has("greenhouse:spacex"), true);
  assert.equal(VERIFIED_BOARDS_MAP.has("lever:palantir"), true);
  assert.equal(VERIFIED_BOARDS_MAP.has("smartrecruiters:AveryDennison"), true);
  assert.equal(VERIFIED_BOARDS_MAP.has("greenhouse:evil-ssrf-token"), false);
});

test("Redline 4: All 8 Blind Critic search queries resolve accurately", () => {
  // 1. OpenAI -> Company Board (875 Ashby roles)
  const openai = resolveAndAnalyzeCompact("OpenAI", hydrated);
  assert.equal(openai.entityKind, "company");
  assert.equal(openai.verdict, "COMPANY_BOARD");
  assert.equal(openai.openRoles, 875);
  assert.equal(openai.companyAts, "Ashby");

  // 2. SpaceX -> Company Board (3,631 Greenhouse roles)
  const spacex = resolveAndAnalyzeCompact("SpaceX", hydrated);
  assert.equal(spacex.entityKind, "company");
  assert.equal(spacex.verdict, "COMPANY_BOARD");
  assert.equal(spacex.openRoles, 3631);
  assert.equal(spacex.companyAts, "Greenhouse");

  // 3. Claude -> Skill/AI Signal (NOT COOKED)
  const claude = resolveAndAnalyzeCompact("Claude", hydrated);
  assert.equal(claude.entityKind, "skill");
  assert.equal(claude.verdict, "SKILL_SIGNAL");
  assert.ok(claude.openRoles > 100, `Expected >100 Claude jobs, got ${claude.openRoles}`);

  // 4. Remote -> Location Slice
  const remote = resolveAndAnalyzeCompact("Remote", hydrated);
  assert.equal(remote.entityKind, "location");
  assert.equal(remote.verdict, "LOCATION_SLICE");
  assert.ok(remote.openRoles > 1000, `Expected >1000 Remote jobs, got ${remote.openRoles}`);

  // 5. Plumber -> OFF THE RADAR · SAFE (5 SpaceX Starbase roles, 0% AI)
  const plumber = resolveAndAnalyzeCompact("Plumber", hydrated);
  assert.equal(plumber.verdict, "SAFE_PHYSICAL");
  assert.equal(plumber.openRoles, 5);
  assert.equal(plumber.aiRequiredPct, 0);

  // 6. Frontend Dev -> COOKED (95 roles, 31 boards, 77.9% AI, 65.3% Senior+)
  const fe = resolveAndAnalyzeCompact("Frontend Dev", hydrated);
  assert.equal(fe.verdict, "COOKED");
  assert.equal(fe.openRoles, 95);
  assert.equal(fe.companiesHiring, 31);
  assert.equal(fe.aiRequiredPct, 77.9);
  assert.equal(fe.seniorPlusPct, 65.3);

  // 7. Product Designer -> AI-SHIFTED (259 roles, 73 boards, 86.1% AI, diversified companies!)
  const pd = resolveAndAnalyzeCompact("Product Designer", hydrated);
  assert.equal(pd.verdict, "AI-SHIFTED");
  assert.equal(pd.openRoles, 259);
  assert.equal(pd.companiesHiring, 73);
  assert.equal(pd.aiRequiredPct, 86.1);
  const uniqueSampleCompanies = new Set(pd.sampleJobs.map((j) => j.company));
  assert.ok(
    uniqueSampleCompanies.size >= 6,
    `Expected >=6 distinct companies in Product Designer sampleJobs, got ${uniqueSampleCompanies.size}`,
  );

  // 8. Gibberish -> NO_MATCH (0 roles, zero NaN)
  const gib = resolveAndAnalyzeCompact("zxqv123", hydrated);
  assert.equal(gib.verdict, "NO_MATCH");
  assert.equal(gib.openRoles, 0);
  assert.equal(Number.isNaN(gib.aiRequiredPct), false);
});

test("Explorer queries across all 27,666 jobs execute in <20ms with exact counts", () => {
  const t0 = performance.now();
  const res = queryExplorerJobs(hydrated, {
    ...DEFAULT_EXPLORER_FILTERS,
    roleId: "Frontend Dev",
    aiMode: "AI_ONLY",
  });
  const ms = performance.now() - t0;
  assert.equal(res.total, 74); // 77.9% of 95 = 74
  assert.ok(ms < 20, `Expected <20ms explorer query, got ${ms.toFixed(2)}ms`);
});
