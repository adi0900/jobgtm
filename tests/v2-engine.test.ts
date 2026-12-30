import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_EXPLORER_FILTERS,
  hydrateFromShards,
  queryExplorerJobs,
  type CompactManifestV3,
  type CompactShardV3,
} from "../src/lib/compactIndex.ts";
import { resolveAndAnalyzeCompact } from "../src/lib/resolver.ts";
import {
  getVerifiedBoard,
  VERIFIED_BOARDS_COUNT,
} from "../src/generated/verified-boards.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const V3_DIR = path.join(ROOT, "public", "data", "v3");

const manifest = JSON.parse(
  fs.readFileSync(path.join(V3_DIR, "manifest.json"), "utf8"),
) as CompactManifestV3;
const shards: CompactShardV3[] = [];
for (let s = 0; s < manifest.shardCount; s++) {
  shards.push(
    JSON.parse(
      fs.readFileSync(path.join(V3_DIR, `shard-${s}.json`), "utf8"),
    ) as CompactShardV3,
  );
}
const hydrated = hydrateFromShards(manifest, shards);

test("Sharded v3 index preserves exact 2,986 boards, 193,102 jobs, and 6 ATS platforms", () => {
  assert.equal(hydrated.n, 193102);
  assert.equal(hydrated.fullyLoaded, true);
  assert.equal(hydrated.boards.length, 2986);
  assert.equal(VERIFIED_BOARDS_COUNT, 2986);
  assert.equal(manifest.ats.length, 6);
  assert.equal(manifest.sources.length, 6);

  // Verify O(1) SSRF whitelist across all 6 ATS platforms
  assert.ok(getVerifiedBoard("greenhouse", "spacex"));
  assert.ok(getVerifiedBoard("ashby", "openai"));
  assert.ok(getVerifiedBoard("lever", "veeva"));
  assert.ok(getVerifiedBoard("smartrecruiters", "Wise"));
  assert.ok(getVerifiedBoard("recruitee", "duravermeer"));
  assert.ok(getVerifiedBoard("pinpoint", "impulsespace"));
  assert.equal(getVerifiedBoard("greenhouse", "evil-ssrf-token"), undefined);
});

test("All 8+ entity search queries resolve accurately across 193,102 jobs", () => {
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

  // 3. Anthropic -> Company Board (735 Greenhouse roles)
  const anthropic = resolveAndAnalyzeCompact("Anthropic", hydrated);
  assert.equal(anthropic.entityKind, "company");
  assert.equal(anthropic.openRoles, 735);

  // 4. Claude -> Skill/AI Signal (NOT COOKED)
  const claude = resolveAndAnalyzeCompact("Claude", hydrated);
  assert.equal(claude.entityKind, "skill");
  assert.equal(claude.verdict, "SKILL_SIGNAL");
  assert.ok(claude.openRoles > 1000, `Expected >1000 Claude jobs, got ${claude.openRoles}`);

  // 5. Remote -> Location Slice
  const remote = resolveAndAnalyzeCompact("Remote", hydrated);
  assert.equal(remote.entityKind, "location");
  assert.equal(remote.verdict, "LOCATION_SLICE");
  assert.ok(remote.openRoles > 10000, `Expected >10000 Remote jobs, got ${remote.openRoles}`);

  // 6. Plumber -> OFF THE RADAR · SAFE
  const plumber = resolveAndAnalyzeCompact("Plumber", hydrated);
  assert.equal(plumber.verdict, "SAFE_PHYSICAL");
  assert.ok(plumber.openRoles <= 50);

  // 7. Frontend Dev -> Real multi-hundred count with precision taxonomy
  const fe = resolveAndAnalyzeCompact("Frontend Dev", hydrated);
  assert.equal(fe.normalizedRole, "Frontend Engineer");
  assert.ok(fe.openRoles >= 900, `Expected >=900 Frontend roles, got ${fe.openRoles}`);
  assert.ok(fe.companiesHiring >= 400);

  // 8. Product Designer -> Diversified companies
  const pd = resolveAndAnalyzeCompact("Product Designer", hydrated);
  assert.ok(pd.openRoles >= 1000, `Expected >=1000 Product Designer roles, got ${pd.openRoles}`);
  const uniqueSampleCompanies = new Set(pd.sampleJobs.map((j) => j.company));
  assert.ok(
    uniqueSampleCompanies.size >= 6,
    `Expected >=6 distinct companies in Product Designer sampleJobs, got ${uniqueSampleCompanies.size}`,
  );

  // 9. Software Engineer -> Large global count
  const swe = resolveAndAnalyzeCompact("Software Engineer", hydrated);
  assert.equal(swe.verdict, "HIRING");
  assert.ok(swe.openRoles >= 12000, `Expected >=12000 SWE roles, got ${swe.openRoles}`);

  // 10. Gibberish -> NO_MATCH (0 roles, zero NaN)
  const gib = resolveAndAnalyzeCompact("zxqv123", hydrated);
  assert.equal(gib.verdict, "NO_MATCH");
  assert.equal(gib.openRoles, 0);
  assert.equal(Number.isNaN(gib.aiRequiredPct), false);
});

test("Explorer queries across all 193,102 jobs execute in <15ms", () => {
  // Warmup role mask cache + JIT
  queryExplorerJobs(hydrated, { ...DEFAULT_EXPLORER_FILTERS, roleId: "Frontend Engineer" });

  const t0 = performance.now();
  const res = queryExplorerJobs(hydrated, {
    ...DEFAULT_EXPLORER_FILTERS,
    roleId: "Frontend Engineer",
    aiMode: "AI_ONLY",
  });
  const ms = performance.now() - t0;
  assert.ok(res.total > 500, `Expected >500 AI Frontend roles, got ${res.total}`);
  assert.ok(ms < 15, `Expected <15ms explorer query, got ${ms.toFixed(2)}ms`);
});
