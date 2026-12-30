#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import {
  analyzeRole,
  buildBenchmarkLeaderboard,
  computeMetricsFromMatched,
} from "../src/lib/analyzer.ts";
import {
  ATS_PLATFORMS,
  buildShardedIndexV3,
  hydrateFromShards,
  materializeJob,
} from "../src/lib/compactIndex.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const NDJSON_PATH = path.join(ROOT, "data", "live-jobs-v3.ndjson");
const META_PATH = path.join(ROOT, "data", "live-meta-v3.json");
const OUT_DATA_DIR = path.join(ROOT, "src", "data");
const OUT_GEN_DIR = path.join(ROOT, "src", "generated");
const OUT_PUBLIC_DATA = path.join(ROOT, "public", "data");
const OUT_V3_DIR = path.join(OUT_PUBLIC_DATA, "v3");

// Curated recognizable direct-employer tokens prioritized for page-1 homepage live job stream
const FEATURED_TOKENS = [
  "anthropic",
  "openai",
  "stripe",
  "spacex",
  "databricks",
  "cloudflare",
  "airbnb",
  "figma",
  "andurilindustries",
  "palantir",
  "scaleai",
  "ramp",
  "vercel",
  "linear",
  "cursor",
  "perplexity",
  "coinbase",
  "discord",
  "notion",
  "roblox",
  "veeva",
  "impulsespace",
  "wise",
  "ubisoft",
  "samsara",
  "plaid",
  "brex",
  "gusto",
  "deel",
  "intercom",
  "elevenlabs",
  "harvey",
  "cursor",
  "cognition",
  "duravermeer",
  "transperfect",
];

async function readNdjsonJobs(filePath) {
  const jobs = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    jobs.push(JSON.parse(trimmed));
  }
  return jobs;
}

function pickInitial100DiverseJobs(hydrated) {
  const featuredSet = new Set(FEATURED_TOKENS);
  const picked = [];
  const perBoard = new Map();

  // Pass 1: collect featured recognizable employers + guarantee all 6 ATS appear on Page 1
  const featuredIndices = [];
  const otherIndices = [];
  const atsFirst = new Map();
  for (let i = 0; i < hydrated.n; i++) {
    const b = hydrated.boards[hydrated.colB[i]];
    if (!b) continue;
    if (!atsFirst.has(b.ats)) {
      atsFirst.set(b.ats, i);
    }
    if (featuredSet.has(b.lowerToken)) {
      featuredIndices.push(i);
    } else if (otherIndices.length < 3000) {
      otherIndices.push(i);
    }
  }

  const addIfFresh = (idx, maxPerBoard = 1) => {
    const bi = hydrated.colB[idx];
    const c = perBoard.get(bi) ?? 0;
    if (c >= maxPerBoard) return false;
    perBoard.set(bi, c + 1);
    picked.push({ ...materializeJob(hydrated, idx), jobIdx: idx });
    return true;
  };

  // Put top recognizable featured brands FIRST, then ensure all 6 ATS are represented on page 1
  for (const idx of featuredIndices) {
    if (picked.length >= 18) break;
    addIfFresh(idx, 1);
  }
  for (const idx of atsFirst.values()) {
    addIfFresh(idx, 1);
  }
  for (const idx of featuredIndices) {
    if (picked.length >= 45) break;
    addIfFresh(idx, 1);
  }
  for (const idx of otherIndices) {
    if (picked.length >= 100) break;
    addIfFresh(idx, 1);
  }
  for (const idx of featuredIndices) {
    if (picked.length >= 100) break;
    addIfFresh(idx, 2);
  }

  return picked.slice(0, 100);
}

async function main() {
  const t0 = Date.now();
  const metaJson = JSON.parse(fs.readFileSync(META_PATH, "utf8"));
  const jobs = await readNdjsonJobs(NDJSON_PATH);
  const now = new Date(metaJson.fetchedAtUtc || Date.now());

  const index = {
    version: 3,
    fetchedAtUtc: metaJson.fetchedAtUtc,
    fetchedAtEt: metaJson.fetchedAtEt,
    totalBoards: metaJson.totalBoards,
    successfulBoards: metaJson.successfulBoards || metaJson.totalBoards,
    totalJobs: jobs.length,
    sources: metaJson.sources || [],
    boards: metaJson.boards || [],
    jobs,
  };

  // Remove stale v2 single-blob artifact if present
  const staleV2 = path.join(OUT_PUBLIC_DATA, "jobs-compact.v2.json");
  if (fs.existsSync(staleV2)) {
    fs.unlinkSync(staleV2);
  }

  // 1. Emit sharded columnar v3 index into public/data/v3/
  fs.rmSync(OUT_V3_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_V3_DIR, { recursive: true });
  const { manifest, shards } = buildShardedIndexV3(index, 25000);

  const manifestPath = path.join(OUT_V3_DIR, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
  const manifestKb = (fs.statSync(manifestPath).size / 1024).toFixed(1);

  const shardSizesKb = [];
  for (const sh of shards) {
    const p = path.join(OUT_V3_DIR, `shard-${sh.s}.json`);
    fs.writeFileSync(p, JSON.stringify(sh), "utf8");
    shardSizesKb.push((fs.statSync(p).size / 1024).toFixed(1));
  }

  // 2. Hydrate v3 index to compute per-board stats & lean tuple-packed SSRF whitelist
  const hydrated = hydrateFromShards(manifest, shards);

  // 3. Emit lean tuple-packed src/generated/verified-boards.ts (< 110 KB raw for 2,986 boards)
  fs.mkdirSync(OUT_GEN_DIR, { recursive: true });
  const packedTuples = hydrated.boards.map((b) => [
    Math.max(0, ATS_PLATFORMS.indexOf(b.ats)),
    b.token,
    b.company,
    b.count,
  ]);

  const whitelistSource = `// AUTO-GENERATED by scripts/build-static-data.mjs: DO NOT EDIT MANUALLY
import type { AtsId, AtsPlatform } from "../lib/greenhouse.ts";

export interface VerifiedBoardEntry {
  atsId: AtsId;
  ats: AtsPlatform;
  token: string;
  company: string;
  snapshotCount: number;
  officialBoardUrl: string;
}

const ATS_BY_IDX: ReadonlyArray<readonly [AtsId, AtsPlatform]> = [
  ["greenhouse", "Greenhouse"],
  ["ashby", "Ashby"],
  ["lever", "Lever"],
  ["smartrecruiters", "SmartRecruiters"],
  ["recruitee", "Recruitee"],
  ["pinpoint", "Pinpoint"],
];

function boardUrlFor(atsId: AtsId, token: string): string {
  const safe = encodeURIComponent(token);
  switch (atsId) {
    case "greenhouse":
      return \`https://boards.greenhouse.io/\${safe}\`;
    case "ashby":
      return \`https://jobs.ashbyhq.com/\${safe}\`;
    case "lever":
      return \`https://jobs.lever.co/\${safe}\`;
    case "smartrecruiters":
      return \`https://careers.smartrecruiters.com/\${safe}\`;
    case "recruitee":
      return \`https://\${safe}.recruitee.com/\`;
    case "pinpoint":
      return \`https://\${safe}.pinpointhq.com/\`;
  }
}

// Tuple: [atsIdx, token, company, snapshotCount]
export const VERIFIED_BOARDS_PACKED: ReadonlyArray<
  readonly [number, string, string, number]
> = ${JSON.stringify(packedTuples)};

export const VERIFIED_BOARDS_COUNT = VERIFIED_BOARDS_PACKED.length;

let _mapCache: Map<string, VerifiedBoardEntry> | null = null;

export function getVerifiedBoard(
  atsId: AtsId,
  token: string,
): VerifiedBoardEntry | undefined {
  if (!_mapCache) {
    _mapCache = new Map<string, VerifiedBoardEntry>();
    for (let i = 0; i < VERIFIED_BOARDS_PACKED.length; i++) {
      const [atsIdx, tok, company, snapshotCount] = VERIFIED_BOARDS_PACKED[i];
      const [id, label] = ATS_BY_IDX[atsIdx] || ATS_BY_IDX[0];
      _mapCache.set(\`\${id}:\${tok}\`, {
        atsId: id,
        ats: label,
        token: tok,
        company,
        snapshotCount,
        officialBoardUrl: boardUrlFor(id, tok),
      });
    }
  }
  return _mapCache.get(\`\${atsId}:\${token}\`);
}
`;
  const vbPath = path.join(OUT_GEN_DIR, "verified-boards.ts");
  fs.writeFileSync(vbPath, whitelistSource, "utf8");
  const vbKb = (fs.statSync(vbPath).size / 1024).toFixed(1);

  // 4. Compute Global Market Summary + 100 diverse live jobs + 20 Benchmark Leaderboard + Presets
  const leaderboard = buildBenchmarkLeaderboard(index, now);

  const globalAnalysisFull = computeMetricsFromMatched(jobs, {
    query: "",
    normalizedRole: "All Live Jobs",
    entityKind: "global",
    matchStrategy: "global",
    totalBoards: index.successfulBoards,
    totalIndexJobs: index.totalJobs,
    now,
    sampleLimit: 12,
  });
  const initial100Jobs = pickInitial100DiverseJobs(hydrated);
  globalAnalysisFull.sampleJobs = initial100Jobs.slice(0, 8);

  // Build compact preset alias map pointing to leaderboard indices (keeps initial-state.json < 220 KB)
  const presetAliases = {
    "frontend dev": "Frontend Engineer",
    "video editor": "Motion / Video Editor",
    copywriter: "Copywriter / Content Writer",
    "junior dev": "Junior Software Engineer",
    "junior engineer": "Junior Software Engineer",
    sales: "Account Executive / Sales",
    marketing: "Marketing Manager",
    recruiter: "Recruiter / Talent",
    "qa engineer": "QA / Test Engineer",
  };

  // Global counts from hydrated index
  let globalAiCount = 0;
  let globalSeniorCount = 0;
  let globalJuniorCount = 0;
  let globalFresh7dCount = 0;
  let globalRemoteCount = 0;
  const cutoff7dSec = Math.floor((now.getTime() - 7 * 24 * 3600 * 1000) / 1000);
  for (let i = 0; i < hydrated.n; i++) {
    const fl = hydrated.colF[i];
    if (fl & 8) globalAiCount++;
    if (fl & 16) globalRemoteCount++;
    const sen = fl & 7;
    if (sen === 2 || sen === 3 || sen === 4) globalSeniorCount++;
    else if (sen === 0) globalJuniorCount++;
    if (hydrated.colTs[i] >= cutoff7dSec && hydrated.colTs[i] > 0) {
      globalFresh7dCount++;
    }
  }

  // Keep initial-state.json compact (< 250 KB): top 200 boards for instant boot; all 2,986 hydrate from manifest.json
  const topBoards = hydrated.boards
    .map((b) => ({
      token: b.token,
      company: b.company,
      ats: b.ats,
      atsId: b.atsId,
      count: b.count,
      aiPct: b.aiPct,
      seniorPct: b.seniorPct,
      fresh7dCount: b.fresh7dCount,
      officialBoardUrl: b.officialBoardUrl,
      key: b.key,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 200);

  const initialState = {
    meta: {
      fetchedAtUtc: index.fetchedAtUtc,
      fetchedAtEt: index.fetchedAtEt,
      totalBoards: index.successfulBoards,
      totalJobs: index.totalJobs,
      globalAiCount,
      globalAiPct: Math.round((globalAiCount / Math.max(1, hydrated.n)) * 1000) / 10,
      globalSeniorCount,
      globalSeniorPct:
        Math.round((globalSeniorCount / Math.max(1, hydrated.n)) * 1000) / 10,
      globalJuniorCount,
      globalJuniorPct:
        Math.round((globalJuniorCount / Math.max(1, hydrated.n)) * 1000) / 10,
      globalFresh7dCount,
      globalFresh7dPct:
        Math.round((globalFresh7dCount / Math.max(1, hydrated.n)) * 1000) / 10,
      globalRemoteCount,
      sources: index.sources,
    },
    boards: topBoards,
    globalAnalysis: globalAnalysisFull,
    initialLiveFeed: initial100Jobs,
    leaderboard,
    presetAliases,
  };

  fs.mkdirSync(OUT_DATA_DIR, { recursive: true });
  const outInitPath = path.join(OUT_DATA_DIR, "initial-state.json");
  fs.writeFileSync(outInitPath, JSON.stringify(initialState), "utf8");
  const initKb = (fs.statSync(outInitPath).size / 1024).toFixed(1);

  const dtSec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `Built v3 in ${dtSec}s: manifest.json (${manifestKb} KB) + ${shards.length} shards (${shardSizesKb.join(", ")} KB), verified-boards.ts (${packedTuples.length} boards, ${vbKb} KB), initial-state.json (${initKb} KB)`,
  );
  console.log("Top 10 Benchmark Roles:");
  for (const r of leaderboard.slice(0, 10)) {
    console.log(
      `  ${r.normalizedRole.padEnd(28)} ${String(r.openRoles).padStart(6)} roles | ${String(r.companiesHiring).padStart(4)} boards | AI ${r.aiRequiredPct.toFixed(1).padStart(5)}% | Sr+ ${r.seniorPlusPct.toFixed(1).padStart(5)}% | Score ${r.demandScore} | ${r.verdict}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
