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

export interface CompactJobsIndexV2 {
  v: 2;
  fetchedAtUtc: string;
  fetchedAtEt: string;
  sources: AtsSourceSummary[];
  ats: AtsPlatform[];
  sen: SeniorityTier[];
  boards: CompactBoardTuple[];
  locs: string[];
  depts: string[];
  aiTerms: string[];
  skills: string[];
  urlPrefs: string[];
  n: number;
  c: {
    id: string[];
    b: number[];
    t: string[];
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
  raw: CompactJobsIndexV2;
  n: number;
  nowMs: number;
  boards: HydratedBoardInfo[];
  boardByKey: Map<string, HydratedBoardInfo>;
  lowerTitle: string[];
  lowerLoc: string[];
  lowerDept: string[];
  skillToIdx: Map<string, number>;
  aiTermToIdx: Map<string, number>;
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

export function buildCompactIndex(index: LiveJobsIndex): CompactJobsIndexV2 {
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

  // Pre-sort jobs by updatedAt DESC at build time so default newest-first sort is O(1)
  const sortedJobs = [...index.jobs].sort(
    (a, b) => parseTsSec(b.updatedAt) - parseTsSec(a.updatedAt),
  );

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

  const colId: string[] = [];
  const colBoard: number[] = [];
  const colTitle: string[] = [];
  const colLoc: number[] = [];
  const colDept: number[] = [];
  const colTs: number[] = [];
  const colFlags: number[] = [];
  const colAi: number[] = [];
  const colSkLo: number[] = [];
  const colSkHi: number[] = [];
  const colUrlPref: number[] = [];
  const colUrlTail: string[] = [];

  for (const j of sortedJobs) {
    const ats = j.ats || "Greenhouse";
    const bKey = `${ats}:${j.boardToken}`;
    let bIdx = boardKeyToIdx.get(bKey);
    if (bIdx === undefined) {
      bIdx = boards.length;
      boardKeyToIdx.set(bKey, bIdx);
      boards.push([j.boardToken, j.company, Math.max(0, ATS_PLATFORMS.indexOf(ats)), 0]);
    }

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
    for (const s of j.skills || []) {
      const idx = intern(skillMap, skills, s);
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
    colTitle.push(j.title);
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

  return {
    v: 2,
    fetchedAtUtc: index.fetchedAtUtc,
    fetchedAtEt: index.fetchedAtEt,
    sources: index.sources,
    ats: ATS_PLATFORMS,
    sen: SENIORITY_TIERS,
    boards,
    locs,
    depts,
    aiTerms,
    skills,
    urlPrefs,
    n: sortedJobs.length,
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
  };
}

export function hydrateCompactIndex(raw: CompactJobsIndexV2): HydratedCompactIndex {
  const n = raw.n;
  const nowMs = raw.fetchedAtUtc ? Date.parse(raw.fetchedAtUtc) || Date.now() : Date.now();
  const cutoff7dSec = Math.floor((nowMs - 7 * 24 * 3600 * 1000) / 1000);

  const bAi = new Int32Array(raw.boards.length);
  const bSen = new Int32Array(raw.boards.length);
  const bFresh7 = new Int32Array(raw.boards.length);
  const bCount = new Int32Array(raw.boards.length);

  const lowerTitle = new Array<string>(n);
  for (let i = 0; i < n; i++) {
    lowerTitle[i] = raw.c.t[i].toLowerCase();
    const bi = raw.c.b[i];
    bCount[bi] += 1;
    const fl = raw.c.f[i];
    if (fl & 8) bAi[bi] += 1;
    const sen = fl & 7;
    if (sen === 2 || sen === 3 || sen === 4) bSen[bi] += 1;
    if (raw.c.ts[i] >= cutoff7dSec && raw.c.ts[i] > 0) bFresh7[bi] += 1;
  }

  const boards: HydratedBoardInfo[] = raw.boards.map((tuple, idx) => {
    const [token, company, atsIdx, snapshotCount] = tuple;
    const ats = raw.ats[atsIdx] || "Greenhouse";
    const count = bCount[idx] || snapshotCount;
    const aiCount = bAi[idx];
    const seniorCount = bSen[idx];
    return {
      idx,
      token,
      company,
      ats,
      atsId: atsToId(ats),
      count,
      aiCount,
      aiPct: count > 0 ? Math.round((aiCount / count) * 1000) / 10 : 0,
      seniorCount,
      seniorPct: count > 0 ? Math.round((seniorCount / count) * 1000) / 10 : 0,
      fresh7dCount: bFresh7[idx],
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
  raw.skills.forEach((s, i) => skillToIdx.set(s.toLowerCase(), i));
  const aiTermToIdx = new Map<string, number>();
  raw.aiTerms.forEach((t, i) => aiTermToIdx.set(t.toLowerCase(), i));

  return {
    raw,
    n,
    nowMs,
    boards,
    boardByKey,
    lowerTitle,
    lowerLoc: raw.locs.map((s) => s.toLowerCase()),
    lowerDept: raw.depts.map((s) => s.toLowerCase()),
    skillToIdx,
    aiTermToIdx,
  };
}

export function materializeJob(h: HydratedCompactIndex, i: number): IndexedJob {
  const { raw } = h;
  const c = raw.c;
  const board = h.boards[c.b[i]];
  const flags = c.f[i];
  const senIdx = flags & 7;
  const aiRequired = (flags & 8) !== 0;

  const aiMask = c.am[i];
  const aiTerms: string[] = [];
  if (aiMask !== 0) {
    for (let bit = 0; bit < raw.aiTerms.length; bit++) {
      if (aiMask & (1 << bit)) aiTerms.push(raw.aiTerms[bit]);
    }
  }

  const s0 = c.s0[i];
  const s1 = c.s1[i];
  const skills: string[] = [];
  if (s0 !== 0) {
    for (let bit = 0; bit < 30 && bit < raw.skills.length; bit++) {
      if (s0 & (1 << bit)) skills.push(raw.skills[bit]);
    }
  }
  if (s1 !== 0) {
    for (let bit = 0; bit < 30 && bit + 30 < raw.skills.length; bit++) {
      if (s1 & (1 << bit)) skills.push(raw.skills[bit + 30]);
    }
  }

  const tail = c.ut[i] || c.id[i];
  const url = `${raw.urlPrefs[c.up[i]]}${tail}`;
  const ts = c.ts[i];

  return {
    id: c.id[i],
    company: board.company,
    boardToken: board.token,
    ats: board.ats,
    title: c.t[i],
    location: raw.locs[c.l[i]],
    department: raw.depts[c.d[i]],
    url,
    updatedAt: ts > 0 ? new Date(ts * 1000).toISOString() : "",
    seniority: raw.sen[senIdx] || "unspecified",
    aiRequired,
    aiTerms,
    skills,
  };
}

export function queryExplorerJobs(
  h: HydratedCompactIndex,
  filters: ExplorerFilters,
): { total: number; indices: number[]; pageJobs: Array<IndexedJob & { jobIdx: number }> } {
  const { raw, n, boards, lowerTitle, lowerLoc, lowerDept } = h;
  const c = raw.c;

  const qLower = filters.q.trim().toLowerCase();
  const qTokens = qLower
    ? qLower.split(/\s+/).filter((t) => t.length > 0)
    : [];

  const targetBoardIdx = filters.companyKey
    ? (h.boardByKey.get(filters.companyKey)?.idx ?? -1)
    : -1;
  const targetAtsIdx =
    filters.ats === "ALL" ? -1 : raw.ats.indexOf(filters.ats);

  const skillIdx = filters.skill
    ? (h.skillToIdx.get(filters.skill.toLowerCase()) ?? -1)
    : -1;
  const skillBit = skillIdx >= 0 ? (skillIdx < 30 ? 1 << skillIdx : 1 << (skillIdx - 30)) : 0;
  const skillArr = skillIdx >= 0 ? (skillIdx < 30 ? c.s0 : c.s1) : null;

  const aiTermIdx = filters.aiTerm
    ? (h.aiTermToIdx.get(filters.aiTerm.toLowerCase()) ?? -1)
    : -1;
  const aiTermBit = aiTermIdx >= 0 ? 1 << aiTermIdx : 0;

  const roleDef = filters.roleId ? resolveRoleDefinition(filters.roleId) : null;
  const locQueryLower = filters.locationQuery
    ? filters.locationQuery.trim().toLowerCase()
    : "";

  const nowSec = Math.floor(h.nowMs / 1000);
  const cutoffSec =
    filters.freshness === "7d"
      ? nowSec - 7 * 24 * 3600
      : filters.freshness === "30d"
        ? nowSec - 30 * 24 * 3600
        : 0;

  const matched: number[] = [];

  for (let i = 0; i < n; i++) {
    const bIdx = c.b[i];
    if (targetBoardIdx >= 0 && bIdx !== targetBoardIdx) continue;
    if (targetAtsIdx >= 0 && raw.boards[bIdx][2] !== targetAtsIdx) continue;

    const fl = c.f[i];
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

    if (cutoffSec > 0 && c.ts[i] < cutoffSec) continue;
    if (skillArr && (skillArr[i] & skillBit) === 0) continue;
    if (aiTermBit && (c.am[i] & aiTermBit) === 0) continue;

    if (locQueryLower) {
      const locStr = lowerLoc[c.l[i]];
      if (locQueryLower === "nyc" || locQueryLower === "new york") {
        if (!locStr.includes("new york") && !locStr.includes("nyc")) continue;
      } else if (locQueryLower === "sf" || locQueryLower === "san francisco") {
        if (!locStr.includes("san francisco") && !locStr.includes("bay area")) continue;
      } else if (!locStr.includes(locQueryLower)) {
        continue;
      }
    }

    if (roleDef) {
      const sen = raw.sen[fl & 7] || "unspecified";
      if (roleDef.requireJunior && sen !== "junior") continue;
      const title = c.t[i];
      if (roleDef.titleExclude && roleDef.titleExclude.some((rx) => rx.test(title))) {
        continue;
      }
      if (!roleDef.titleInclude.some((rx) => rx.test(title))) continue;
    }

    if (qTokens.length > 0) {
      const tStr = lowerTitle[i];
      const compStr = boards[bIdx].lowerCompany;
      const locStr = lowerLoc[c.l[i]];
      const deptStr = lowerDept[c.d[i]];
      let ok = true;
      for (let k = 0; k < qTokens.length; k++) {
        const tok = qTokens[k];
        if (
          !tStr.includes(tok) &&
          !compStr.includes(tok) &&
          !locStr.includes(tok) &&
          !deptStr.includes(tok)
        ) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }

    matched.push(i);
  }

  // Note: jobs are already pre-sorted by updatedAt DESC at build time!
  if (filters.sort === "company") {
    matched.sort((a, b) =>
      boards[c.b[a]].company.localeCompare(boards[c.b[b]].company) ||
      c.ts[b] - c.ts[a],
    );
  } else if (filters.sort === "title") {
    matched.sort((a, b) => c.t[a].localeCompare(c.t[b]));
  }

  const pageSize = Math.max(10, Math.min(100, filters.pageSize || 25));
  const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
  const safePage = Math.max(1, Math.min(totalPages, filters.page || 1));
  const start = (safePage - 1) * pageSize;
  const slice = matched.slice(start, start + pageSize);

  const pageJobs = slice.map((jobIdx) => ({
    ...materializeJob(h, jobIdx),
    jobIdx,
  }));

  return {
    total: matched.length,
    indices: matched,
    pageJobs,
  };
}

let cachedPromise: Promise<HydratedCompactIndex> | null = null;
let cachedIndex: HydratedCompactIndex | null = null;

export function getLoadedCompactIndex(): HydratedCompactIndex | null {
  return cachedIndex;
}

export function loadCompactIndex(): Promise<HydratedCompactIndex> {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (cachedPromise) return cachedPromise;

  cachedPromise = fetch("/data/jobs-compact.v2.json")
    .then((res) => {
      if (!res.ok) throw new Error(`Compact index HTTP ${res.status}`);
      return res.json() as Promise<CompactJobsIndexV2>;
    })
    .then((raw) => {
      cachedIndex = hydrateCompactIndex(raw);
      return cachedIndex;
    })
    .catch((err) => {
      cachedPromise = null;
      throw err;
    });

  return cachedPromise;
}

export function _resetCompactIndexCacheForTest(): void {
  cachedIndex = null;
  cachedPromise = null;
}

// Re-export matchesRoleDefinition for convenience in callers
export { matchesRoleDefinition };
