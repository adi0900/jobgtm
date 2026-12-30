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

const LOCATION_PRESETS: Array<{
  label: string;
  aliases: string[];
  match: (loc: string) => boolean;
}> = [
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

  // 1. Exact company name or token match (prefer highest job count if duplicate company names exist across ATS)
  let bestExact: HydratedBoardInfo | null = null;
  for (const b of h.boards) {
    if (
      b.lowerCompany === clean ||
      b.lowerToken === clean ||
      b.lowerCompany.replace(/\s+/g, "") === compactClean ||
      b.lowerToken.replace(/[^a-z0-9]/g, "") === compactClean
    ) {
      if (!bestExact || b.count > bestExact.count) bestExact = b;
    }
  }
  if (bestExact) return bestExact;

  // 2. Prefix match for unambiguous company names (>= 5 chars)
  if (clean.length >= 5) {
    let bestPref: HydratedBoardInfo | null = null;
    for (const b of h.boards) {
      if (
        b.lowerCompany.startsWith(clean) &&
        clean.length >= Math.min(6, b.lowerCompany.length)
      ) {
        if (!bestPref || b.count > bestPref.count) bestPref = b;
      }
    }
    return bestPref;
  }
  return null;
}

/**
 * Universal multi-entity analyzer over the sharded 193,102-job / 2,986-board index.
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
  const { manifest, colB, colT, colL, colD, colF, colAm, colS0, colS1 } = h;

  // 1. Company Board match (e.g., "OpenAI", "SpaceX", "Anthropic", "Stripe")
  const company = findCompanyMatch(clean, h);
  if (company) {
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      if (colB[i] === company.idx) {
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
    const tMask = new Uint8Array(manifest.titles.length);
    for (let ti = 0; ti < manifest.titles.length; ti++) {
      if (rx.test(manifest.titles[ti])) tMask[ti] = 1;
    }
    for (let i = 0; i < h.n; i++) {
      if (tMask[colT[i]]) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }
    if (matched.length <= 50) {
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
    const tMask = new Uint8Array(manifest.titles.length);
    for (let ti = 0; ti < manifest.titles.length; ti++) {
      const title = manifest.titles[ti];
      if (roleDef.titleExclude && roleDef.titleExclude.some((rx) => rx.test(title))) {
        continue;
      }
      if (roleDef.titleInclude.some((rx) => rx.test(title))) {
        tMask[ti] = 1;
      }
    }

    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      if (roleDef.requireJunior && (colF[i] & 7) !== 0) continue;
      if (tMask[colT[i]]) {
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
    const skArr = skillIdx !== undefined ? (skillIdx < 30 ? colS0 : colS1) : null;

    for (let i = 0; i < h.n; i++) {
      const hitAi = aiBit !== 0 && (colAm[i] & aiBit) !== 0;
      const hitSk = skArr !== null && (skArr[i] & skBit) !== 0;
      if (hitAi || hitSk) {
        matched.push({ ...materializeJob(h, i), jobIdx: i });
      }
    }

    const label =
      aiTermIdx !== undefined
        ? manifest.aiTerms[aiTermIdx]
        : manifest.skills[skillIdx!];

    return computeMetricsFromMatched(matched, {
      query: trimmed,
      normalizedRole: label,
      entityKind: "skill",
      matchStrategy: "skill",
      totalBoards,
      totalIndexJobs,
      now,
      aiTermFilter: aiTermIdx !== undefined ? manifest.aiTerms[aiTermIdx] : undefined,
      skillFilter: skillIdx !== undefined ? manifest.skills[skillIdx] : undefined,
    });
  }

  // 5. Location / Remote match (e.g., "Remote", "San Francisco", "NYC", "London")
  const locPreset = LOCATION_PRESETS.find((p) => p.aliases.includes(clean));
  if (locPreset) {
    const lMask = new Uint8Array(h.lowerLocs.length);
    for (let li = 0; li < h.lowerLocs.length; li++) {
      if (locPreset.match(h.lowerLocs[li])) lMask[li] = 1;
    }
    const isRemotePreset = locPreset.label === "Remote";
    const matched: Array<IndexedJob & { jobIdx: number }> = [];
    for (let i = 0; i < h.n; i++) {
      if ((isRemotePreset && (colF[i] & 16) !== 0) || lMask[colL[i]]) {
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

  // 6. Multi-field keyword fallback via dictionary bitsets
  const tokens = clean.split(/[\s/-]+/).filter((t) => t.length >= 2);
  const matched: Array<IndexedJob & { jobIdx: number }> = [];
  if (tokens.length > 0) {
    const tokenMasks = tokens.map((tok) => {
      const tM = new Uint8Array(h.lowerTitles.length);
      for (let i = 0; i < h.lowerTitles.length; i++) if (h.lowerTitles[i].includes(tok)) tM[i] = 1;
      const bM = new Uint8Array(h.boards.length);
      for (let i = 0; i < h.boards.length; i++) if (h.boards[i].lowerCompany.includes(tok)) bM[i] = 1;
      const lM = new Uint8Array(h.lowerLocs.length);
      for (let i = 0; i < h.lowerLocs.length; i++) if (h.lowerLocs[i].includes(tok)) lM[i] = 1;
      const dM = new Uint8Array(h.lowerDepts.length);
      for (let i = 0; i < h.lowerDepts.length; i++) if (h.lowerDepts[i].includes(tok)) dM[i] = 1;
      return { t: tM, b: bM, l: lM, d: dM };
    });

    for (let i = 0; i < h.n; i++) {
      let ok = true;
      for (let k = 0; k < tokenMasks.length; k++) {
        const tm = tokenMasks[k];
        if (!tm.t[colT[i]] && !tm.b[colB[i]] && !tm.l[colL[i]] && !tm.d[colD[i]]) {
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
    normalizedRole: trimmed || "All Live Jobs",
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
  fallbackBoards: Array<{ token: string; company: string; ats?: string; count: number; key?: string }>,
): AutocompleteItem[] {
  const q = rawQuery.trim().toLowerCase();
  const items: AutocompleteItem[] = [];

  if (!q) {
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
        meta: `${b.count.toLocaleString("en-US")} live roles · ${b.ats || "ATS"}`,
        count: b.count,
        companyKey: b.key,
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
      .filter(
        (x) =>
          x.company.toLowerCase().includes(q) || x.token.toLowerCase().includes(q),
      )
      .slice(0, 3)) {
      items.push({
        kind: "COMPANY",
        label: b.company,
        query: b.company,
        meta: `${b.count.toLocaleString("en-US")} live roles`,
        count: b.count,
        companyKey: b.key,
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
  if (h && h.fullyLoaded) {
    const seen = new Set<string>();
    for (const term of h.manifest.aiTerms) {
      if (term.toLowerCase().includes(q) && !seen.has(term.toLowerCase())) {
        seen.add(term.toLowerCase());
        const idx = h.aiTermToIdx.get(term.toLowerCase())!;
        const bit = 1 << idx;
        let cnt = 0;
        for (let i = 0; i < h.n; i++) if (h.colAm[i] & bit) cnt++;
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
    for (const sk of h.manifest.skills) {
      if (sk.toLowerCase().includes(q) && !seen.has(sk.toLowerCase())) {
        seen.add(sk.toLowerCase());
        const idx = h.skillToIdx.get(sk.toLowerCase())!;
        const bit = idx < 30 ? 1 << idx : 1 << (idx - 30);
        const arr = idx < 30 ? h.colS0 : h.colS1;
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
    if (
      loc.label.toLowerCase().includes(q) ||
      loc.aliases.some((a) => a.includes(q))
    ) {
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
  if (h && h.loadedCount > 0 && q.length >= 3) {
    const tHit = new Uint8Array(h.lowerTitles.length);
    for (let ti = 0; ti < h.lowerTitles.length; ti++) {
      if (h.lowerTitles[ti].includes(q)) tHit[ti] = 1;
    }
    let added = 0;
    const seenCompanies = new Set<number>();
    const scanLimit = Math.min(h.n, 60000);
    for (let i = 0; i < scanLimit && added < 3; i++) {
      if (!h.colId[i]) continue;
      if (tHit[h.colT[i]]) {
        const bIdx = h.colB[i];
        if (seenCompanies.has(bIdx) && added < 2) continue;
        seenCompanies.add(bIdx);
        const b = h.boards[bIdx];
        items.push({
          kind: "LIVE_JOB",
          label: h.manifest.titles[h.colT[i]],
          query: h.manifest.titles[h.colT[i]],
          meta: `${b.company} · ${b.ats} · Verify Live`,
          jobIdx: i,
        });
        added++;
      }
    }
  }

  return items.slice(0, 10);
}
