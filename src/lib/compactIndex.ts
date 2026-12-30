import type {
  AtsId,
  AtsPlatform,
  AtsSourceSummary,
  IndexedJob,
  LiveJobsIndex,
  SeniorityTier,
} from "./greenhouse.ts";
import { matchesRoleDefinition, resolveRoleDefinition } from "./taxonomy.ts";

export const ATS_PLATFORMS: AtsPlatform[] = [
  "Greenhouse",
  "Ashby",
  "Lever",
  "SmartRecruiters",
  "Recruitee",
  "Pinpoint",
];

export const SENIORITY_TIERS: SeniorityTier[] = [
  "junior",
  "mid",
  "senior",
  "staff_lead",
  "exec",
  "unspecified",
];

// [token, company, atsIdx, snapshotCount]
export type CompactBoardTuple = [string, string, number, number];

export interface CompactManifestV3 {
  v: 3;
  buildId: string;
  fetchedAtUtc: string;
  fetchedAtEt: string;
  n: number;
  shardCount: number;
  shardSizes: number[];
  sources: AtsSourceSummary[];
  ats: AtsPlatform[];
  sen: SeniorityTier[];
  boards: CompactBoardTuple[];
  titles: string[];
  locs: string[];
  depts: string[];
  aiTerms: string[];
  skills: string[];
  urlPrefs: string[];
}

export interface CompactShardV3 {
  s: number;
  n: number;
  c: {
    id: string[];
    b: number[];
    t: number[];
    l: number[];
    d: number[];
    ts: number[];
    f: number[];
    am: number[];
    s0: number[];
    s1: number[];
    up: number[];
    ut: string[];
  };
}

export interface HydratedBoardInfo {
  idx: number;
  token: string;
  company: string;
  ats: AtsPlatform;
  atsId: AtsId;
  count: number;
  aiCount: number;
  aiPct: number;
  seniorCount: number;
  seniorPct: number;
  fresh7dCount: number;
  officialBoardUrl: string;
  key: string; // `${ats}:${token}`
  lowerCompany: string;
  lowerToken: string;
}

export interface HydratedCompactIndex {
  manifest: CompactManifestV3;
  n: number;
  loadedCount: number;
  fullyLoaded: boolean;
  nowMs: number;
  boards: HydratedBoardInfo[];
  boardByKey: Map<string, HydratedBoardInfo>;
  lowerTitles: string[];
  lowerLocs: string[];
  lowerDepts: string[];
  skillToIdx: Map<string, number>;
  aiTermToIdx: Map<string, number>;
  roleMaskCache: Map<string, Uint8Array>;
  // Flat TypedArray columns across all shards
  colB: Uint16Array;
  colT: Uint32Array;
  colL: Uint32Array;
  colD: Uint32Array;
  colTs: Uint32Array;
  colF: Uint8Array;
  colAm: Uint32Array;
  colS0: Uint32Array;
  colS1: Uint32Array;
  colUp: Uint16Array;
  colId: string[];
  colUt: string[];
  shardLoaded: Uint8Array;
  shardOffsets: number[];
}

export interface ExplorerFilters {
  q: string;
  roleId: string | null;
  companyKey: string | null;
  ats: AtsPlatform | "ALL";
  seniority: "ALL" | "junior" | "mid" | "senior_plus";
  aiMode: "ALL" | "AI_ONLY" | "ZERO_AI";
  freshness: "ALL" | "7d" | "30d";
  remoteOnly: boolean;
  locationQuery: string | null;
  skill: string | null;
  aiTerm: string | null;
  sort: "newest" | "company" | "title";
  page: number;
  pageSize: number;
  diversifyPage1?: boolean;
}

export const DEFAULT_EXPLORER_FILTERS: ExplorerFilters = {
  q: "",
  roleId: null,
  companyKey: null,
  ats: "ALL",
  seniority: "ALL",
  aiMode: "ALL",
  freshness: "ALL",
  remoteOnly: false,
  locationQuery: null,
  skill: null,
  aiTerm: null,
  sort: "newest",
  page: 1,
  pageSize: 25,
};

export function atsToId(ats: AtsPlatform): AtsId {
  switch (ats) {
    case "Greenhouse":
      return "greenhouse";
    case "Ashby":
      return "ashby";
    case "Lever":
      return "lever";
    case "SmartRecruiters":
      return "smartrecruiters";
    case "Recruitee":
      return "recruitee";
    case "Pinpoint":
      return "pinpoint";
  }
}

export function atsShortBadge(ats: AtsPlatform): string {
  switch (ats) {
    case "Greenhouse":
      return "GH";
    case "Ashby":
      return "ASH";
    case "Lever":
      return "LEV";
    case "SmartRecruiters":
      return "SR";
    case "Recruitee":
      return "REC";
    case "Pinpoint":
      return "PIN";
  }
}

export function officialBoardUrlFor(ats: AtsPlatform, token: string): string {
  const safe = encodeURIComponent(token);
  switch (ats) {
    case "Greenhouse":
      return `https://boards.greenhouse.io/${safe}`;
    case "Ashby":
      return `https://jobs.ashbyhq.com/${safe}`;
    case "Lever":
      return `https://jobs.lever.co/${safe}`;
    case "SmartRecruiters":
      return `https://careers.smartrecruiters.com/${safe}`;
    case "Recruitee":
      return `https://${safe}.recruitee.com/`;
    case "Pinpoint":
      return `https://${safe}.pinpointhq.com/`;
  }
}

function intern(map: Map<string, number>, arr: string[], val: string): number {
  const existing = map.get(val);
  if (existing !== undefined) return existing;
  const next = arr.length;
  map.set(val, next);
  arr.push(val);
  return next;
}

function parseTsSec(iso: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
}

export function buildShardedIndexV3(
  index: LiveJobsIndex,
  shardSize = 25000,
): { manifest: CompactManifestV3; shards: CompactShardV3[] } {
  const boardKeyToIdx = new Map<string, number>();
  const boards: CompactBoardTuple[] = [];

  for (const b of index.boards) {
    if (!b.ok) continue;
    const atsIdx = Math.max(0, ATS_PLATFORMS.indexOf(b.ats));
    const key = `${b.ats}:${b.token}`;
    if (!boardKeyToIdx.has(key)) {
      boardKeyToIdx.set(key, boards.length);
      boards.push([b.token, b.company, atsIdx, b.count]);
    }
  }

  // Sort globally by updatedAt DESC so newest-first pagination is O(1) across shards
  const sortedJobs = [...index.jobs].sort(
    (a, b) => parseTsSec(b.updatedAt) - parseTsSec(a.updatedAt),
  );

  const titleMap = new Map<string, number>();
  const titles: string[] = [];
  const locMap = new Map<string, number>();
  const locs: string[] = [];
  const deptMap = new Map<string, number>();
  const depts: string[] = [];
  const skillMap = new Map<string, number>();
  const skills: string[] = [];
  const aiMap = new Map<string, number>();
  const aiTerms: string[] = [];
  const urlPrefMap = new Map<string, number>();
  const urlPrefs: string[] = [];

  const shardCount = Math.max(1, Math.ceil(sortedJobs.length / shardSize));
  const shards: CompactShardV3[] = [];
  const shardSizes: number[] = [];

  for (let s = 0; s < shardCount; s++) {
    const start = s * shardSize;
    const end = Math.min(sortedJobs.length, start + shardSize);
    const colId: string[] = [];
    const colBoard: number[] = [];
    const colTitle: number[] = [];
    const colLoc: number[] = [];
    const colDept: number[] = [];
    const colTs: number[] = [];
    const colFlags: number[] = [];
    const colAi: number[] = [];
    const colSkLo: number[] = [];
    const colSkHi: number[] = [];
    const colUrlPref: number[] = [];
    const colUrlTail: string[] = [];

    for (let i = start; i < end; i++) {
      const j = sortedJobs[i];
      const ats = j.ats || "Greenhouse";
      const bKey = `${ats}:${j.boardToken}`;
      let bIdx = boardKeyToIdx.get(bKey);
      if (bIdx === undefined) {
        bIdx = boards.length;
        boardKeyToIdx.set(bKey, bIdx);
        boards.push([
          j.boardToken,
          j.company,
          Math.max(0, ATS_PLATFORMS.indexOf(ats)),
          0,
        ]);
      }

      const tIdx = intern(titleMap, titles, j.title || "Open Role");
      const lIdx = intern(locMap, locs, j.location || "Unspecified");
      const dIdx = intern(deptMap, depts, j.department || "General");
      const ts = parseTsSec(j.updatedAt);
      const senIdx = Math.max(0, SENIORITY_TIERS.indexOf(j.seniority));
      const aiReq = j.aiRequired ? 1 : 0;
      const isRemote =
        /\bremote\b/i.test(j.location || "") || /\bremote\b/i.test(j.title || "")
          ? 1
          : 0;
      const flags = senIdx | (aiReq << 3) | (isRemote << 4);

      let aiMask = 0;
      for (const t of j.aiTerms || []) {
        const idx = intern(aiMap, aiTerms, t);
        if (idx < 30) aiMask |= 1 << idx;
      }

      let skLo = 0;
      let skHi = 0;
      for (const sk of j.skills || []) {
        const idx = intern(skillMap, skills, sk);
        if (idx < 30) skLo |= 1 << idx;
        else if (idx < 60) skHi |= 1 << (idx - 30);
      }

      const u = j.url || "";
      const lastSlash = u.lastIndexOf("/");
      const pref = lastSlash > 8 ? u.slice(0, lastSlash + 1) : "";
      const tail = lastSlash > 8 ? u.slice(lastSlash + 1) : u;
      const pIdx = intern(urlPrefMap, urlPrefs, pref);
      const compactTail = tail === String(j.id) ? "" : tail;

      colId.push(String(j.id));
      colBoard.push(bIdx);
      colTitle.push(tIdx);
      colLoc.push(lIdx);
      colDept.push(dIdx);
      colTs.push(ts);
      colFlags.push(flags);
      colAi.push(aiMask);
      colSkLo.push(skLo);
      colSkHi.push(skHi);
      colUrlPref.push(pIdx);
      colUrlTail.push(compactTail);
    }

    shards.push({
      s,
      n: colId.length,
      c: {
        id: colId,
        b: colBoard,
        t: colTitle,
        l: colLoc,
        d: colDept,
        ts: colTs,
        f: colFlags,
        am: colAi,
        s0: colSkLo,
        s1: colSkHi,
        up: colUrlPref,
        ut: colUrlTail,
      },
    });
    shardSizes.push(colId.length);
  }

  const buildId = `${sortedJobs.length}-${boards.length}-${(index.fetchedAtUtc || "").replace(/[^0-9]/g, "").slice(0, 12)}`;

  const manifest: CompactManifestV3 = {
    v: 3,
    buildId,
    fetchedAtUtc: index.fetchedAtUtc,
    fetchedAtEt: index.fetchedAtEt,
    n: sortedJobs.length,
    shardCount: shards.length,
    shardSizes,
    sources: index.sources,
    ats: ATS_PLATFORMS,
    sen: SENIORITY_TIERS,
    boards,
    titles,
    locs,
    depts,
    aiTerms,
    skills,
    urlPrefs,
  };

  return { manifest, shards };
}

export function allocateHydratedIndex(
  manifest: CompactManifestV3,
): HydratedCompactIndex {
  const n = manifest.n;
  const nowMs = manifest.fetchedAtUtc
    ? Date.parse(manifest.fetchedAtUtc) || Date.now()
    : Date.now();

  const shardOffsets: number[] = [];
  let acc = 0;
  for (const sz of manifest.shardSizes) {
    shardOffsets.push(acc);
    acc += sz;
  }

  const boards: HydratedBoardInfo[] = manifest.boards.map((tuple, idx) => {
    const [token, company, atsIdx, snapshotCount] = tuple;
    const ats = manifest.ats[atsIdx] || "Greenhouse";
    return {
      idx,
      token,
      company,
      ats,
      atsId: atsToId(ats),
      count: snapshotCount,
      aiCount: 0,
      aiPct: 0,
      seniorCount: 0,
      seniorPct: 0,
      fresh7dCount: 0,
      officialBoardUrl: officialBoardUrlFor(ats, token),
      key: `${ats}:${token}`,
      lowerCompany: company.toLowerCase(),
      lowerToken: token.toLowerCase(),
    };
  });

  const boardByKey = new Map<string, HydratedBoardInfo>();
  for (const b of boards) {
    boardByKey.set(b.key, b);
  }

  const skillToIdx = new Map<string, number>();
  manifest.skills.forEach((s, i) => skillToIdx.set(s.toLowerCase(), i));
  const aiTermToIdx = new Map<string, number>();
  manifest.aiTerms.forEach((t, i) => aiTermToIdx.set(t.toLowerCase(), i));

  return {
    manifest,
    n,
    loadedCount: 0,
    fullyLoaded: false,
    nowMs,
    boards,
    boardByKey,
    lowerTitles: manifest.titles.map((s) => s.toLowerCase()),
    lowerLocs: manifest.locs.map((s) => s.toLowerCase()),
    lowerDepts: manifest.depts.map((s) => s.toLowerCase()),
    skillToIdx,
    aiTermToIdx,
    roleMaskCache: new Map<string, Uint8Array>(),
    colB: new Uint16Array(n),
    colT: new Uint32Array(n),
    colL: new Uint32Array(n),
    colD: new Uint32Array(n),
    colTs: new Uint32Array(n),
    colF: new Uint8Array(n),
    colAm: new Uint32Array(n),
    colS0: new Uint32Array(n),
    colS1: new Uint32Array(n),
    colUp: new Uint16Array(n),
    colId: new Array<string>(n),
    colUt: new Array<string>(n),
    shardLoaded: new Uint8Array(manifest.shardCount),
    shardOffsets,
  };
}

export function applyShardToHydrated(
  h: HydratedCompactIndex,
  shard: CompactShardV3,
): void {
  if (h.shardLoaded[shard.s]) return;
  const off = h.shardOffsets[shard.s] ?? 0;
  const c = shard.c;
  const cutoff7dSec = Math.floor((h.nowMs - 7 * 24 * 3600 * 1000) / 1000);

  for (let i = 0; i < shard.n; i++) {
    const g = off + i;
    const bIdx = c.b[i];
    const fl = c.f[i];
    const ts = c.ts[i];
    h.colB[g] = bIdx;
    h.colT[g] = c.t[i];
    h.colL[g] = c.l[i];
    h.colD[g] = c.d[i];
    h.colTs[g] = ts;
    h.colF[g] = fl;
    h.colAm[g] = c.am[i];
    h.colS0[g] = c.s0[i];
    h.colS1[g] = c.s1[i];
    h.colUp[g] = c.up[i];
    h.colId[g] = c.id[i];
    h.colUt[g] = c.ut[i];

    const board = h.boards[bIdx];
    if (board) {
      if (fl & 8) board.aiCount += 1;
      const sen = fl & 7;
      if (sen === 2 || sen === 3 || sen === 4) board.seniorCount += 1;
      if (ts >= cutoff7dSec && ts > 0) board.fresh7dCount += 1;
    }
  }

  h.shardLoaded[shard.s] = 1;
  h.loadedCount += shard.n;

  let allDone = true;
  for (let s = 0; s < h.shardLoaded.length; s++) {
    if (!h.shardLoaded[s]) {
      allDone = false;
      break;
    }
  }
  if (allDone) {
    h.fullyLoaded = true;
    for (const b of h.boards) {
      const denom = Math.max(1, b.count);
      b.aiPct = Math.round((b.aiCount / denom) * 1000) / 10;
      b.seniorPct = Math.round((b.seniorCount / denom) * 1000) / 10;
    }
  }
}

export function hydrateFromShards(
  manifest: CompactManifestV3,
  shards: CompactShardV3[],
): HydratedCompactIndex {
  const h = allocateHydratedIndex(manifest);
  for (const sh of shards) {
    applyShardToHydrated(h, sh);
  }
  return h;
}

export function materializeJob(h: HydratedCompactIndex, i: number): IndexedJob {
  const m = h.manifest;
  const board = h.boards[h.colB[i]];
  const flags = h.colF[i];
  const senIdx = flags & 7;
  const aiRequired = (flags & 8) !== 0;

  const aiMask = h.colAm[i];
  const aiTerms: string[] = [];
  if (aiMask !== 0) {
    for (let bit = 0; bit < m.aiTerms.length; bit++) {
      if (aiMask & (1 << bit)) aiTerms.push(m.aiTerms[bit]);
    }
  }

  const s0 = h.colS0[i];
  const s1 = h.colS1[i];
  const skills: string[] = [];
  if (s0 !== 0) {
    for (let bit = 0; bit < 30 && bit < m.skills.length; bit++) {
      if (s0 & (1 << bit)) skills.push(m.skills[bit]);
    }
  }
  if (s1 !== 0) {
    for (let bit = 0; bit < 30 && bit + 30 < m.skills.length; bit++) {
      if (s1 & (1 << bit)) skills.push(m.skills[bit + 30]);
    }
  }

  const id = h.colId[i];
  const tail = h.colUt[i] || id;
  const url = `${m.urlPrefs[h.colUp[i]]}${tail}`;
  const ts = h.colTs[i];

  return {
    id,
    company: board?.company || "Employer",
    boardToken: board?.token || "",
    ats: board?.ats || "Greenhouse",
    title: m.titles[h.colT[i]] || "",
    location: m.locs[h.colL[i]] || "Unspecified",
    department: m.depts[h.colD[i]] || "General",
    url,
    updatedAt: ts > 0 ? new Date(ts * 1000).toISOString() : "",
    seniority: m.sen[senIdx] || "unspecified",
    aiRequired,
    aiTerms,
    skills,
  };
}

/**
 * High-speed <10ms query engine across 193,102+ rows using dictionary-bitset pre-filtering.
 */
export function queryExplorerJobs(
  h: HydratedCompactIndex,
  filters: ExplorerFilters,
): {
  total: number;
  pageJobs: Array<IndexedJob & { jobIdx: number }>;
} {
  const { manifest, boards, lowerTitles, lowerLocs, lowerDepts } = h;
  const qLower = filters.q.trim().toLowerCase();
  const qTokens = qLower
    ? qLower.split(/\s+/).filter((t) => t.length > 0)
    : [];

  const targetBoardIdx = filters.companyKey
    ? (h.boardByKey.get(filters.companyKey)?.idx ?? -1)
    : -1;
  const targetAtsIdx =
    filters.ats === "ALL" ? -1 : manifest.ats.indexOf(filters.ats);

  const skillIdx = filters.skill
    ? (h.skillToIdx.get(filters.skill.toLowerCase()) ?? -1)
    : -1;
  const skillBit =
    skillIdx >= 0 ? (skillIdx < 30 ? 1 << skillIdx : 1 << (skillIdx - 30)) : 0;
  const skillArr = skillIdx >= 0 ? (skillIdx < 30 ? h.colS0 : h.colS1) : null;

  const aiTermIdx = filters.aiTerm
    ? (h.aiTermToIdx.get(filters.aiTerm.toLowerCase()) ?? -1)
    : -1;
  const aiTermBit = aiTermIdx >= 0 ? 1 << aiTermIdx : 0;

  const roleDef = filters.roleId ? resolveRoleDefinition(filters.roleId) : null;
  const locQueryLower = filters.locationQuery
    ? filters.locationQuery.trim().toLowerCase()
    : "";

  // Pre-compute and cache dictionary bitset per roleId in O(|uniqueStrings|) once
  let roleTitleMask: Uint8Array | null = null;
  if (roleDef) {
    const cached = h.roleMaskCache.get(roleDef.id);
    if (cached) {
      roleTitleMask = cached;
    } else {
      roleTitleMask = new Uint8Array(manifest.titles.length);
      for (let ti = 0; ti < manifest.titles.length; ti++) {
        const title = manifest.titles[ti];
        if (roleDef.titleExclude && roleDef.titleExclude.some((rx) => rx.test(title))) {
          continue;
        }
        if (roleDef.titleInclude.some((rx) => rx.test(title))) {
          roleTitleMask[ti] = 1;
        }
      }
      h.roleMaskCache.set(roleDef.id, roleTitleMask);
    }
  }

  let locMask: Uint8Array | null = null;
  if (locQueryLower) {
    locMask = new Uint8Array(lowerLocs.length);
    for (let li = 0; li < lowerLocs.length; li++) {
      const s = lowerLocs[li];
      if (locQueryLower === "nyc" || locQueryLower === "new york") {
        if (s.includes("new york") || s.includes("nyc")) locMask[li] = 1;
      } else if (locQueryLower === "sf" || locQueryLower === "san francisco") {
        if (s.includes("san francisco") || s.includes("bay area")) locMask[li] = 1;
      } else if (s.includes(locQueryLower)) {
        locMask[li] = 1;
      }
    }
  }

  // Per-token dictionary masks for multi-field text search
  const tokenMasks: Array<{
    t: Uint8Array;
    b: Uint8Array;
    l: Uint8Array;
    d: Uint8Array;
  }> = [];
  for (const tok of qTokens) {
    const tM = new Uint8Array(lowerTitles.length);
    for (let i = 0; i < lowerTitles.length; i++) if (lowerTitles[i].includes(tok)) tM[i] = 1;
    const bM = new Uint8Array(boards.length);
    for (let i = 0; i < boards.length; i++) {
      if (boards[i].lowerCompany.includes(tok) || boards[i].lowerToken.includes(tok)) bM[i] = 1;
    }
    const lM = new Uint8Array(lowerLocs.length);
    for (let i = 0; i < lowerLocs.length; i++) if (lowerLocs[i].includes(tok)) lM[i] = 1;
    const dM = new Uint8Array(lowerDepts.length);
    for (let i = 0; i < lowerDepts.length; i++) if (lowerDepts[i].includes(tok)) dM[i] = 1;
    tokenMasks.push({ t: tM, b: bM, l: lM, d: dM });
  }

  const nowSec = Math.floor(h.nowMs / 1000);
  const cutoffSec =
    filters.freshness === "7d"
      ? nowSec - 7 * 24 * 3600
      : filters.freshness === "30d"
        ? nowSec - 30 * 24 * 3600
        : 0;

  const matched: number[] = [];
  const colB = h.colB;
  const colT = h.colT;
  const colL = h.colL;
  const colD = h.colD;
  const colTs = h.colTs;
  const colF = h.colF;
  const colAm = h.colAm;

  // Iterate only loaded shards in order (pre-sorted updatedAt DESC)
  for (let s = 0; s < manifest.shardCount; s++) {
    if (!h.shardLoaded[s]) continue;
    const startIdx = h.shardOffsets[s];
    const endIdx = startIdx + manifest.shardSizes[s];

    for (let i = startIdx; i < endIdx; i++) {
      const bIdx = colB[i];
      if (targetBoardIdx >= 0 && bIdx !== targetBoardIdx) continue;
      if (targetAtsIdx >= 0 && manifest.boards[bIdx][2] !== targetAtsIdx) continue;

      const fl = colF[i];
      if (filters.aiMode === "AI_ONLY" && (fl & 8) === 0) continue;
      if (filters.aiMode === "ZERO_AI" && (fl & 8) !== 0) continue;
      if (filters.remoteOnly && (fl & 16) === 0) continue;

      if (filters.seniority !== "ALL") {
        const sen = fl & 7;
        if (filters.seniority === "junior" && sen !== 0) continue;
        if (filters.seniority === "mid" && sen !== 1) continue;
        if (
          filters.seniority === "senior_plus" &&
          sen !== 2 &&
          sen !== 3 &&
          sen !== 4
        ) {
          continue;
        }
      }

      if (cutoffSec > 0 && colTs[i] < cutoffSec) continue;
      if (skillArr && (skillArr[i] & skillBit) === 0) continue;
      if (aiTermBit && (colAm[i] & aiTermBit) === 0) continue;
      if (locMask && !locMask[colL[i]]) continue;

      if (roleDef && roleTitleMask) {
        if (roleDef.requireJunior && (fl & 7) !== 0) continue;
        if (!roleTitleMask[colT[i]]) continue;
      }

      if (tokenMasks.length > 0) {
        const ti = colT[i];
        const li = colL[i];
        const di = colD[i];
        let ok = true;
        for (let k = 0; k < tokenMasks.length; k++) {
          const tm = tokenMasks[k];
          if (!tm.t[ti] && !tm.b[bIdx] && !tm.l[li] && !tm.d[di]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      matched.push(i);
    }
  }

  if (filters.sort === "company") {
    matched.sort(
      (a, b) =>
        boards[colB[a]].company.localeCompare(boards[colB[b]].company) ||
        colTs[b] - colTs[a],
    );
  } else if (filters.sort === "title") {
    matched.sort((a, b) =>
      manifest.titles[colT[a]].localeCompare(manifest.titles[colT[b]]),
    );
  }

  const pageSize = Math.max(10, Math.min(100, filters.pageSize || 25));
  const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
  const safePage = Math.max(1, Math.min(totalPages, filters.page || 1));

  let slice: number[];
  // Optional company-diversified Page 1 for Global Homepage Feed:
  // Prioritizes fresh live openings from recognizable direct employers across all 6 ATS platforms (max 1 per board)
  if (
    filters.diversifyPage1 &&
    safePage === 1 &&
    filters.sort === "newest" &&
    !filters.companyKey &&
    matched.length > pageSize
  ) {
    const MARQUEE_ORDER = [
      "openai",
      "anthropic",
      "spacex",
      "andurilindustries",
      "stripe",
      "databricks",
      "airbnb",
      "coinbase",
      "figma",
      "ramp",
      "cloudflare",
      "reddit",
      "veeva",
      "transperfect",
      "impulsespace",
      "westerndigital",
      "roblox",
      "discord",
      "plaid",
      "scaleai",
      "palantir",
      "linear",
      "vercel",
      "spotify",
      "intercom",
      "notion",
      "cursor",
      "perplexity",
      "davies",
      "averydennison",
    ];
    const marqueeRank = new Map<string, number>();
    MARQUEE_ORDER.forEach((tok, r) => marqueeRank.set(tok, r));

    // Find newest matching row per marquee board across all matched jobs
    const marqueeBestByRank = new Map<number, number>();
    for (let k = 0; k < matched.length; k++) {
      const idx = matched[k];
      const b = boards[colB[idx]];
      const rank = marqueeRank.get(b.lowerToken);
      if (rank === undefined || marqueeBestByRank.has(rank)) continue;
      // Prefer ASCII/Latin English-readable title for the marquee lead row
      const title = manifest.titles[colT[idx]] || "";
      if (/[^\x00-\x7F]/.test(title)) continue;
      marqueeBestByRank.set(rank, idx);
      if (marqueeBestByRank.size >= Math.min(pageSize, MARQUEE_ORDER.length)) break;
    }

    const picked: number[] = [];
    const perBoard = new Map<number, number>();
    const pickedSet = new Set<number>();

    // First emit marquee employers in curated 6-ATS diversity order
    for (let r = 0; r < MARQUEE_ORDER.length && picked.length < pageSize; r++) {
      const idx = marqueeBestByRank.get(r);
      if (idx === undefined) continue;
      const bi = colB[idx];
      if ((perBoard.get(bi) ?? 0) >= 1) continue;
      perBoard.set(bi, 1);
      picked.push(idx);
      pickedSet.add(idx);
    }

    // Fill any remaining slots with newest diverse employers
    const scanCap = Math.min(matched.length, 6000);
    for (let k = 0; k < scanCap && picked.length < pageSize; k++) {
      const idx = matched[k];
      if (pickedSet.has(idx)) continue;
      const bi = colB[idx];
      const c = perBoard.get(bi) ?? 0;
      if (c >= 1) continue;
      perBoard.set(bi, c + 1);
      picked.push(idx);
      pickedSet.add(idx);
    }
    if (picked.length < pageSize) {
      for (let k = 0; k < matched.length && picked.length < pageSize; k++) {
        if (!pickedSet.has(matched[k])) {
          picked.push(matched[k]);
          pickedSet.add(matched[k]);
        }
      }
    }
    slice = picked;
  } else {
    const start = (safePage - 1) * pageSize;
    slice = matched.slice(start, start + pageSize);
  }

  const pageJobs = slice.map((jobIdx) => ({
    ...materializeJob(h, jobIdx),
    jobIdx,
  }));

  return {
    total: matched.length,
    pageJobs,
  };
}

let cachedPromise: Promise<HydratedCompactIndex> | null = null;
let cachedIndex: HydratedCompactIndex | null = null;

export function getLoadedCompactIndex(): HydratedCompactIndex | null {
  return cachedIndex;
}

export function loadCompactIndexProgressive(
  onProgress?: (loaded: number, total: number, current: HydratedCompactIndex) => void,
): Promise<HydratedCompactIndex> {
  if (cachedIndex && cachedIndex.fullyLoaded) {
    return Promise.resolve(cachedIndex);
  }
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    const mRes = await fetch("/data/v3/manifest.json");
    if (!mRes.ok) throw new Error(`Manifest HTTP ${mRes.status}`);
    const manifest = (await mRes.json()) as CompactManifestV3;
    const hydrated = allocateHydratedIndex(manifest);
    cachedIndex = hydrated;

    const shardPromises = Array.from({ length: manifest.shardCount }, (_, s) =>
      fetch(`/data/v3/shard-${s}.json?v=${encodeURIComponent(manifest.buildId)}`)
        .then((r) => {
          if (!r.ok) throw new Error(`Shard ${s} HTTP ${r.status}`);
          return r.json() as Promise<CompactShardV3>;
        })
        .then((shard) => {
          applyShardToHydrated(hydrated, shard);
          if (onProgress) {
            onProgress(hydrated.loadedCount, hydrated.n, hydrated);
          }
        }),
    );

    await Promise.all(shardPromises);
    return hydrated;
  })().catch((err) => {
    cachedPromise = null;
    throw err;
  });

  return cachedPromise;
}

export function loadCompactIndex(): Promise<HydratedCompactIndex> {
  return loadCompactIndexProgressive();
}

export function _resetCompactIndexCacheForTest(): void {
  cachedIndex = null;
  cachedPromise = null;
}

export { matchesRoleDefinition };
