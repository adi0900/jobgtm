import {
  computeMetricsFromMatched,
  type RoleAnalysisResult,
} from "./analyzer.ts";
import {
  materializeJob,
  type HydratedBoardInfo,
  type HydratedCompactIndex,
} from "./compactIndex.ts";
import {
  detectPhysicalTrade,
  matchesRoleDefinition,
  normalizeQuery,
  ROLE_DEFINITIONS,
  resolveRoleDefinition,
} from "./taxonomy.ts";
import type { IndexedJob } from "./greenhouse.ts";

export interface AutocompleteItem {
  kind: "COMPANY" | "ROLE" | "SKILL" | "LOCATION" | "LIVE_JOB";
  label: string;
  query: string;
  meta: string;
  count?: number;
  jobIdx?: number;
  companyKey?: string;
}

const LOCATION_PRESETS: Array<{ label: string; aliases: string[]; match: (loc: string) => boolean }> = [
  {
    label: "Remote",
    aliases: ["remote", "remote us", "work from home", "wfh", "distributed"],
    match: (loc) => loc.includes("remote"),
  },
  {
    label: "San Francisco",
    aliases: ["san francisco", "sf", "bay area", "silicon valley"],
    match: (loc) => loc.includes("san francisco") || loc.includes("bay area"),
  },
  {
    label: "New York",
    aliases: ["new york", "nyc", "manhattan", "brooklyn"],
    match: (loc) => loc.includes("new york") || loc.includes("nyc"),
  },
  {
    label: "London",
    aliases: ["london", "uk", "united kingdom"],
    match: (loc) => loc.includes("london") || loc.includes("united kingdom"),
  },
  {
    label: "Seattle",
    aliases: ["seattle", "bellevue"],
    match: (loc) => loc.includes("seattle") || loc.includes("bellevue"),
  },
  {
    label: "Austin",
    aliases: ["austin"],
    match: (loc) => loc.includes("austin"),
  },
  {
    label: "Los Angeles",
    aliases: ["los angeles", "la", "hawthorne"],
    match: (loc) => loc.includes("los angeles") || loc.includes("hawthorne"),
  },
];

function findCompanyMatch(
  clean: string,
  h: HydratedCompactIndex,
): HydratedBoardInfo | null {
  if (!clean || clean.length < 2) return null;
  const compactClean = clean.replace(/\s+/g, "");

  // 1. Exact company name or token match
  for (const b of h.boards) {
    if (
      b.lowerCompany === clean ||
      b.lowerToken === clean ||
      b.lowerCompany.replace(/\s+/g, "") === compactClean ||
      b.lowerToken.replace(/[^a-z0-9]/g, "") === compactClean
    ) {
      return b;
    }
  }

  // 2. Prefix / clean word match for unambiguous company names (>= 4 chars)
  if (clean.length >= 4) {
    for (const b of h.boards) {
      if (
        b.lowerCompany.startsWith(clean) &&
        clean.length >= Math.min(5, b.lowerCompany.length)
      ) {
        return b;
      }
    }
  }
  return null;
}

/**
 * Universal multi-entity analyzer over the compact 27,666-job index.
 * Strictly resolves Companies -> Physical Trades -> Roles -> Skills/AI Terms -> Locations -> Keyword fallback.
 */
export function resolveAndAnalyzeCompact(
  rawQuery: string,
  h: HydratedCompactIndex,
): RoleAnalysisResult {
  const trimmed = rawQuery.trim();
  const clean = normalizeQuery(trimmed);
  const now = new Date(h.nowMs);
  const totalBoards = h.boards.length;
  const totalIndexJobs = h.n;
  const c = h.raw.c;

  // 1. Company Board match (e.g., "OpenAI", "SpaceX", "Anthropic", "Stripe")
  const company = findCompanyMatch(clean, h);
  if (company) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      if (c.b[i] === company.idx) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
    return computeMetricsFromMatched(matched, {
      query: trimmed,
      normalizedRole: company.company,
      entityKind: "company",
      matchStrategy: "company",
      totalBoards,
      totalIndexJobs,
      now,
      companyKey: company.key,
      companyAts: company.ats,
      companyToken: company.token,
    });
  }

  // 2. Physical trade check (e.g., "Plumber", "Electrician")
  const physicalTrade = detectPhysicalTrade(trimmed);
  if (physicalTrade) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    const rx = new RegExp(`\\b${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    for (let i = 0; i < h.n; i++) {
      if (rx.test(c.t[i])) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
    if (matched.length <= 10) {
      return computeMetricsFromMatched(matched, {
        query: trimmed,
        normalizedRole: physicalTrade,
        entityKind: "physical_trade",
        matchStrategy: "physical_trade",
        totalBoards,
        totalIndexJobs,
        now,
        physicalTrade,
      });
    }
  }

  // 3. Canonical Role Taxonomy match (e.g., "Frontend Dev", "Product Designer", "AI / ML Engineer")
  const roleDef = resolveRoleDefinition(trimmed);
  if (roleDef) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      const sen = h.raw.sen[c.f[i] & 7] || "unspecified";
      if (roleDef.requireJunior && sen !== "junior") continue;
      const title = c.t[i];
      if (roleDef.titleExclude && roleDef.titleExclude.some((rx) => rx.test(title))) {
        continue;
      }
      if (roleDef.titleInclude.some((rx) => rx.test(title))) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
    return computeMetricsFromMatched(matched, {
      query: trimmed,
      normalizedRole: roleDef.label,
      entityKind: "role",
      matchStrategy: "taxonomy",
      totalBoards,
      totalIndexJobs,
      now,
      roleId: roleDef.id,
    });
  }

  // 4. Skill or AI Term match (e.g., "Claude", "Rust", "Figma", "PyTorch", "Cursor", "LLM")
  const aiTermIdx = h.aiTermToIdx.get(clean);
  const skillIdx = h.skillToIdx.get(clean);
  if (aiTermIdx !== undefined || skillIdx !== undefined) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    const aiBit = aiTermIdx !== undefined ? 1 << aiTermIdx : 0;
    const skBit =
      skillIdx !== undefined
        ? skillIdx < 30
          ? 1 << skillIdx
          : 1 << (skillIdx - 30)
        : 0;
    const skArr =
      skillIdx !== undefined ? (skillIdx < 30 ? c.s0 : c.s1) : null;

    for (let i = 0; i < h.n; i++) {
      const hitAi = aiBit !== 0 && (c.am[i] & aiBit) !== 0;
      const hitSk = skArr !== null && (skArr[i] & skBit) !== 0;
      if (hitAi || hitSk) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }

    const label =
      aiTermIdx !== undefined
        ? h.raw.aiTerms[aiTermIdx]
        : h.raw.skills[skillIdx!];

    return computeMetricsFromMatched(matched, {
      query: trimmed,
      normalizedRole: label,
      entityKind: "skill",
      matchStrategy: "skill",
      totalBoards,
      totalIndexJobs,
      now,
      aiTermFilter: aiTermIdx !== undefined ? h.raw.aiTerms[aiTermIdx] : undefined,
      skillFilter: skillIdx !== undefined ? h.raw.skills[skillIdx] : undefined,
    });
  }

  // 5. Location / Remote match (e.g., "Remote", "San Francisco", "NYC", "London")
  const locPreset = LOCATION_PRESETS.find((p) => p.aliases.includes(clean));
  if (locPreset) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      const locStr = h.lowerLoc[c.l[i]];
      const isRemFlag = locPreset.label === "Remote" && (c.f[i] & 16) !== 0;
      if (isRemFlag || locPreset.match(locStr)) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
    return computeMetricsFromMatched(matched, {
      query: trimmed,
      normalizedRole: locPreset.label,
      entityKind: "location",
      matchStrategy: "location",
      totalBoards,
      totalIndexJobs,
      now,
      locationFilter: locPreset.label,
    });
  }

  // 6. Multi-field keyword fallback across title + company + dept + location
  const tokens = clean.split(/[\s/-]+/).filter((t) => t.length >= 2);
  const matched: Array<IndexedJob & { jobIdx: number }> = [];
  if (tokens.length > 0) {
    for (let i = 0; i < h.n; i++) {
      const titleL = h.lowerTitle[i];
      const compL = h.boards[c.b[i]].lowerCompany;
      const deptL = h.lowerDept[c.d[i]];
      const locL = h.lowerLoc[c.l[i]];
      let ok = true;
      for (let k = 0; k < tokens.length; k++) {
        const tok = tokens[k];
        if (
          !titleL.includes(tok) &&
          !compL.includes(tok) &&
          !deptL.includes(tok) &&
          !locL.includes(tok)
        ) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
  }

  return computeMetricsFromMatched(matched, {
    query: trimmed,
    normalizedRole: trimmed || "All Roles",
    entityKind: matched.length > 0 ? "role" : "keyword",
    matchStrategy: matched.length > 0 ? "fuzzy" : "no_match",
    totalBoards,
    totalIndexJobs,
    now,
  });
}

export function getAutocompleteSuggestions(
  rawQuery: string,
  h: HydratedCompactIndex | null,
  fallbackLeaderboard: RoleAnalysisResult[],
  fallbackBoards: Array<{ token: string; company: string; ats?: string; count: number }>,
): AutocompleteItem[] {
  const q = rawQuery.trim().toLowerCase();
  const items: AutocompleteItem[] = [];

  if (!q) {
    // Popular starter suggestions
    for (const row of fallbackLeaderboard.slice(0, 4)) {
      items.push({
        kind: "ROLE",
        label: row.normalizedRole,
        query: row.normalizedRole,
        meta: `${row.openRoles.toLocaleString("en-US")} roles · ${row.verdictLabel}`,
        count: row.openRoles,
      });
    }
    const topBoards = h
      ? [...h.boards].sort((a, b) => b.count - a.count).slice(0, 3)
      : fallbackBoards.slice(0, 3);
    for (const b of topBoards) {
      items.push({
        kind: "COMPANY",
        label: b.company,
        query: b.company,
        meta: `${b.count.toLocaleString("en-US")} live roles · ${(b as HydratedBoardInfo).ats || "ATS"}`,
        count: b.count,
        companyKey: (b as HydratedBoardInfo).key,
      });
    }
    return items;
  }

  // 1. Companies (up to 3)
  if (h) {
    const matchedBoards = h.boards
      .filter((b) => b.lowerCompany.includes(q) || b.lowerToken.includes(q))
      .sort((a, b) => {
        const aStarts = a.lowerCompany.startsWith(q) ? 1 : 0;
        const bStarts = b.lowerCompany.startsWith(q) ? 1 : 0;
        return bStarts - aStarts || b.count - a.count;
      })
      .slice(0, 3);
    for (const b of matchedBoards) {
      items.push({
        kind: "COMPANY",
        label: b.company,
        query: b.company,
        meta: `${b.count.toLocaleString("en-US")} live roles · ${b.ats}`,
        count: b.count,
        companyKey: b.key,
      });
    }
  } else {
    for (const b of fallbackBoards
      .filter((x) => x.company.toLowerCase().includes(q) || x.token.toLowerCase().includes(q))
      .slice(0, 3)) {
      items.push({
        kind: "COMPANY",
        label: b.company,
        query: b.company,
        meta: `${b.count.toLocaleString("en-US")} live roles`,
        count: b.count,
      });
    }
  }

  // 2. Roles (up to 3)
  const roleMatches = ROLE_DEFINITIONS.filter(
    (r) =>
      r.label.toLowerCase().includes(q) ||
      r.aliases.some((a) => a.toLowerCase().includes(q)),
  ).slice(0, 3);
  for (const r of roleMatches) {
    const lb = fallbackLeaderboard.find((x) => x.normalizedRole === r.label);
    items.push({
      kind: "ROLE",
      label: r.label,
      query: r.label,
      meta: lb
        ? `${lb.openRoles.toLocaleString("en-US")} roles · ${lb.verdictLabel}`
        : "Canonical role bucket",
      count: lb?.openRoles,
    });
  }

  // 3. Skills & AI terms (up to 3)
  if (h) {
    const seen = new Set<string>();
    for (const term of h.raw.aiTerms) {
      if (term.toLowerCase().includes(q) && !seen.has(term.toLowerCase())) {
        seen.add(term.toLowerCase());
        const idx = h.aiTermToIdx.get(term.toLowerCase())!;
        const bit = 1 << idx;
        let cnt = 0;
        for (let i = 0; i < h.n; i++) if (h.raw.c.am[i] & bit) cnt++;
        items.push({
          kind: "SKILL",
          label: term,
          query: term,
          meta: `${cnt.toLocaleString("en-US")} jobs cite "${term}"`,
          count: cnt,
        });
        if (seen.size >= 2) break;
      }
    }
    for (const sk of h.raw.skills) {
      if (sk.toLowerCase().includes(q) && !seen.has(sk.toLowerCase())) {
        seen.add(sk.toLowerCase());
        const idx = h.skillToIdx.get(sk.toLowerCase())!;
        const bit = idx < 30 ? 1 << idx : 1 << (idx - 30);
        const arr = idx < 30 ? h.raw.c.s0 : h.raw.c.s1;
        let cnt = 0;
        for (let i = 0; i < h.n; i++) if (arr[i] & bit) cnt++;
        items.push({
          kind: "SKILL",
          label: sk,
          query: sk,
          meta: `${cnt.toLocaleString("en-US")} jobs require ${sk}`,
          count: cnt,
        });
        if (seen.size >= 4) break;
      }
    }
  }

  // 4. Locations (up to 2)
  for (const loc of LOCATION_PRESETS) {
    if (loc.label.toLowerCase().includes(q) || loc.aliases.some((a) => a.includes(q))) {
      items.push({
        kind: "LOCATION",
        label: loc.label,
        query: loc.label,
        meta: "Filter live openings by location",
      });
      if (items.filter((x) => x.kind === "LOCATION").length >= 2) break;
    }
  }

  // 5. Direct Live Jobs (up to 3 when query >= 3 chars)
  if (h && q.length >= 3) {
    let added = 0;
    const seenCompanies = new Set<number>();
    for (let i = 0; i < h.n && added < 3; i++) {
      if (h.lowerTitle[i].includes(q)) {
        const bIdx = h.raw.c.b[i];
        if (seenCompanies.has(bIdx) && added < 2) continue;
        seenCompanies.add(bIdx);
        const b = h.boards[bIdx];
        items.push({
          kind: "LIVE_JOB",
          label: h.raw.c.t[i],
          query: h.raw.c.t[i],
          meta: `${b.company} · ${b.ats} · Verify Live`,
          jobIdx: i,
        });
        added++;
      }
    }
  }

  return items.slice(0, 10);
}
