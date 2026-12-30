import type {
  AtsPlatform,
  IndexedJob,
  LiveJobsIndex,
  SeniorityTier,
} from "./greenhouse.ts";
import {
  BENCHMARK_QUERIES,
  detectPhysicalTrade,
  fuzzyMatchJob,
  matchesRoleDefinition,
  resolveRoleDefinition,
} from "./taxonomy.ts";

export type VerdictCode =
  | "GLOBAL_MARKET"
  | "HIRING"
  | "AI-SHIFTED"
  | "COOKED"
  | "SAFE_PHYSICAL"
  | "COMPANY_BOARD"
  | "SKILL_SIGNAL"
  | "LOCATION_SLICE"
  | "NO_MATCH";

export type EntityKind =
  | "global"
  | "role"
  | "physical_trade"
  | "company"
  | "skill"
  | "location"
  | "keyword";

export interface CountItem {
  name: string;
  count: number;
  pct: number;
}

export interface CompanyHiringItem {
  company: string;
  boardToken: string;
  ats: AtsPlatform;
  count: number;
}

export interface SampleJobItem {
  id: string;
  jobIdx?: number;
  company: string;
  boardToken: string;
  ats: AtsPlatform;
  title: string;
  location: string;
  department: string;
  url: string;
  updatedAt: string;
  seniority: SeniorityTier;
  aiRequired: boolean;
  aiTerms: string[];
  skills: string[];
}

export interface FormulaBreakdown {
  volumeComponent: number;
  breadthComponent: number;
  freshnessComponent: number;
  weights: { volume: number; breadth: number; freshness: number };
  ruleApplied: string;
}

export interface RoleAnalysisResult {
  query: string;
  normalizedRole: string;
  entityKind?: EntityKind;
  companyKey?: string;
  companyAts?: AtsPlatform;
  companyToken?: string;
  skillFilter?: string;
  aiTermFilter?: string;
  locationFilter?: string;
  roleId?: string;
  matchStrategy:
    | "global"
    | "taxonomy"
    | "fuzzy"
    | "physical_trade"
    | "company"
    | "skill"
    | "location"
    | "no_match";
  openRoles: number;
  companiesHiring: number;
  totalBoards: number;
  totalIndexJobs: number;
  shareOfIndexPct: number;
  aiRequiredCount: number;
  aiRequiredPct: number;
  seniorPlusCount: number;
  seniorPlusPct: number;
  juniorEntryCount: number;
  juniorEntryPct: number;
  fresh7dCount: number;
  fresh7dPct: number;
  fresh30dCount: number;
  fresh30dPct: number;
  demandScore: number;
  verdict: VerdictCode;
  verdictLabel: string;
  verdictSummary: string;
  formulaBreakdown: FormulaBreakdown;
  topCompanies: CompanyHiringItem[];
  topDepartments?: CountItem[];
  sampleJobs: SampleJobItem[];
  topSkillsToUnlock: CountItem[];
  aiTermsTop: CountItem[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return round1((part / total) * 100);
}

function parseTimestamp(iso: string): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 0 : ts;
}

function topCompaniesPreview(map: Map<string, CompanyHiringItem>): string {
  const names = Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 2)
    .map((c) => c.company);
  return names.length > 0 ? names.join(" & ") : "tech boards";
}

/**
 * Company-diversified round-robin job preview selector.
 * Never returns 5 jobs from the same employer when multiple companies are hiring.
 */
export function pickDiverseSampleJobs<T extends IndexedJob & { jobIdx?: number }>(
  matched: T[],
  limit = 8,
): SampleJobItem[] {
  if (matched.length === 0) return [];

  const sorted = [...matched].sort(
    (a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt),
  );

  // Group into company buckets preserving newest-first order inside each bucket
  const buckets = new Map<string, T[]>();
  const bucketOrder: string[] = [];
  for (const job of sorted) {
    const key = `${job.ats}:${job.boardToken}`;
    const list = buckets.get(key);
    if (list) {
      list.push(job);
    } else {
      buckets.set(key, [job]);
      bucketOrder.push(key);
    }
  }

  // Round-robin pass: take 1 newest job per distinct company, preferring distinct ATS platforms first
  const selected: T[] = [];
  const cursors = new Map<string, number>();

  // Sort bucketOrder so we cycle across different ATS platforms when available
  const atsSeen = new Set<string>();
  const primaryAtsFirst: string[] = [];
  const restBuckets: string[] = [];
  for (const key of bucketOrder) {
    const ats = key.split(":")[0];
    if (!atsSeen.has(ats)) {
      atsSeen.add(ats);
      primaryAtsFirst.push(key);
    } else {
      restBuckets.push(key);
    }
  }
  const orderedKeys = [...primaryAtsFirst, ...restBuckets];

  while (selected.length < limit) {
    let addedInPass = false;
    for (const key of orderedKeys) {
      if (selected.length >= limit) break;
      const list = buckets.get(key)!;
      const idx = cursors.get(key) ?? 0;
      if (idx < list.length) {
        selected.push(list[idx]);
        cursors.set(key, idx + 1);
        addedInPass = true;
      }
    }
    if (!addedInPass) break;
  }

  return selected.map((j) => ({
    id: j.id,
    jobIdx: j.jobIdx,
    company: j.company,
    boardToken: j.boardToken,
    ats: j.ats || "Greenhouse",
    title: j.title,
    location: j.location,
    department: j.department,
    url: j.url,
    updatedAt: j.updatedAt,
    seniority: j.seniority,
    aiRequired: j.aiRequired,
    aiTerms: j.aiTerms,
    skills: j.skills,
  }));
}

export function computeMetricsFromMatched<T extends IndexedJob & { jobIdx?: number }>(
  matched: T[],
  meta: {
    query: string;
    normalizedRole: string;
    entityKind: EntityKind;
    matchStrategy: RoleAnalysisResult["matchStrategy"];
    totalBoards: number;
    totalIndexJobs: number;
    now: Date;
    physicalTrade?: string | null;
    roleId?: string;
    companyKey?: string;
    companyAts?: AtsPlatform;
    companyToken?: string;
    skillFilter?: string;
    aiTermFilter?: string;
    locationFilter?: string;
    sampleLimit?: number;
  },
): RoleAnalysisResult {
  const openRoles = matched.length;
  const companyMap = new Map<string, CompanyHiringItem>();
  const deptCounts = new Map<string, number>();
  let aiRequiredCount = 0;
  let seniorPlusCount = 0;
  let juniorEntryCount = 0;
  let fresh7dCount = 0;
  let fresh30dCount = 0;

  const skillCounts = new Map<string, number>();
  const aiTermCounts = new Map<string, number>();

  const nowMs = meta.now.getTime();
  const ms7d = 7 * 24 * 3600 * 1000;
  const ms30d = 30 * 24 * 3600 * 1000;

  for (const job of matched) {
    const companyKey = `${job.ats}:${job.boardToken}`;
    const existing = companyMap.get(companyKey);
    if (existing) {
      existing.count += 1;
    } else {
      companyMap.set(companyKey, {
        company: job.company,
        boardToken: job.boardToken,
        ats: job.ats,
        count: 1,
      });
    }

    if (job.department && job.department !== "General") {
      deptCounts.set(job.department, (deptCounts.get(job.department) ?? 0) + 1);
    }

    if (job.aiRequired) aiRequiredCount += 1;
    if (
      job.seniority === "senior" ||
      job.seniority === "staff_lead" ||
      job.seniority === "exec"
    ) {
      seniorPlusCount += 1;
    } else if (job.seniority === "junior") {
      juniorEntryCount += 1;
    }

    const updatedMs = parseTimestamp(job.updatedAt);
    if (updatedMs > 0) {
      const age = Math.max(0, nowMs - updatedMs);
      if (age <= ms7d) fresh7dCount += 1;
      if (age <= ms30d) fresh30dCount += 1;
    }

    for (const skill of job.skills) {
      skillCounts.set(skill, (skillCounts.get(skill) ?? 0) + 1);
    }
    for (const term of job.aiTerms) {
      aiTermCounts.set(term, (aiTermCounts.get(term) ?? 0) + 1);
    }
  }

  const companiesHiring = companyMap.size;
  const breadthPct = pct(companiesHiring, meta.totalBoards);
  const shareOfIndexPct =
    meta.totalIndexJobs > 0 ? round2((openRoles / meta.totalIndexJobs) * 100) : 0;
  const aiRequiredPct = pct(aiRequiredCount, openRoles);
  const seniorPlusPct = pct(seniorPlusCount, openRoles);
  const juniorEntryPct = pct(juniorEntryCount, openRoles);
  const fresh7dPct = pct(fresh7dCount, openRoles);
  const fresh30dPct = pct(fresh30dCount, openRoles);

  const isLargeIndex = meta.totalBoards >= 500;
  const volDenom = isLargeIndex ? Math.log10(20000) : Math.log10(2500);
  const breadthDiv = isLargeIndex
    ? Math.max(1, meta.totalBoards * 0.25)
    : Math.max(1, meta.totalBoards * 0.65);

  const volumeComponent =
    openRoles === 0
      ? 0
      : Math.min(100, round1((Math.log10(openRoles + 1) / volDenom) * 100));
  const breadthComponent =
    companiesHiring === 0
      ? 0
      : Math.min(100, round1((companiesHiring / breadthDiv) * 100));
  const freshnessComponent = Math.min(100, round1(fresh30dPct));

  const demandScore = Math.round(
    volumeComponent * 0.5 + breadthComponent * 0.35 + freshnessComponent * 0.15,
  );

  let verdict: VerdictCode;
  let verdictLabel: string;
  let verdictSummary: string;
  let ruleApplied: string;

  const cookedBreadthFloor = isLargeIndex ? 5 : 18;
  const cookedRoleFloor = isLargeIndex ? 250 : 100;
  const hiringBreadthFloor = isLargeIndex ? 15 : 40;
  const hiringRoleFloor = isLargeIndex ? 2000 : 350;

  if (meta.entityKind === "global") {
    verdict = "GLOBAL_MARKET";
    verdictLabel = "GLOBAL LIVE INDEX";
    verdictSummary = `${openRoles.toLocaleString("en-US")} verified live openings across ${companiesHiring.toLocaleString("en-US")} direct-employer boards on 6 official ATS APIs (${aiRequiredPct}% cite AI/LLM, ${seniorPlusPct}% Senior+ vs ${juniorEntryPct}% Junior).`;
    ruleApplied = "entityKind === global -> GLOBAL_MARKET";
  } else if (meta.entityKind === "company") {
    verdict = "COMPANY_BOARD";
    verdictLabel = `${(meta.companyAts || "ATS").toUpperCase()} LIVE BOARD`;
    verdictSummary = `${openRoles.toLocaleString("en-US")} verified live openings on ${meta.normalizedRole}'s official ${meta.companyAts || "ATS"} board, with ${aiRequiredPct}% citing AI/LLM and ${seniorPlusPct}% at Senior+.`;
    ruleApplied = "entityKind === company -> COMPANY_BOARD";
  } else if (meta.entityKind === "skill") {
    verdict = openRoles > 0 ? "SKILL_SIGNAL" : "NO_MATCH";
    verdictLabel = openRoles > 0 ? "SKILL / AI SIGNAL" : "0 MATCHES";
    verdictSummary =
      openRoles > 0
        ? `${openRoles.toLocaleString("en-US")} live openings across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards explicitly cite "${meta.normalizedRole}", with ${seniorPlusPct}% at Senior+ and ${fresh7dPct}% updated in 7d.`
        : `0 live openings mention "${meta.normalizedRole}" across ${meta.totalBoards.toLocaleString("en-US")} verified boards.`;
    ruleApplied = "entityKind === skill -> SKILL_SIGNAL";
  } else if (meta.entityKind === "location") {
    verdict = openRoles > 0 ? "LOCATION_SLICE" : "NO_MATCH";
    verdictLabel = openRoles > 0 ? "LOCATION SLICE" : "0 MATCHES";
    verdictSummary =
      openRoles > 0
        ? `${openRoles.toLocaleString("en-US")} live "${meta.normalizedRole}" roles across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards (${aiRequiredPct}% cite AI/LLM, ${seniorPlusPct}% Senior+).`
        : `0 live openings match location "${meta.normalizedRole}" across ${meta.totalBoards.toLocaleString("en-US")} verified boards.`;
    ruleApplied = "entityKind === location -> LOCATION_SLICE";
  } else if (meta.physicalTrade && openRoles <= 50) {
    verdict = "SAFE_PHYSICAL";
    verdictLabel = "OFF THE RADAR · SAFE";
    verdictSummary =
      openRoles > 0
        ? `${openRoles} live site openings at ${topCompaniesPreview(companyMap)} with ${aiRequiredPct}% AI mention. Hands-on physical trades sit outside software automation.`
        : `0 openings across ${meta.totalBoards.toLocaleString("en-US")} company boards. Physical hands-on trades sit completely outside software automation.`;
    ruleApplied = "physicalTrade && openRoles <= 50 -> SAFE_PHYSICAL";
  } else if (openRoles === 0 && meta.matchStrategy === "no_match") {
    verdict = "NO_MATCH";
    verdictLabel = "0 MATCHING ROLES";
    verdictSummary = `0 live openings matched "${meta.query}" across ${meta.totalBoards.toLocaleString("en-US")} verified boards (${meta.totalIndexJobs.toLocaleString("en-US")} jobs). Try a role, company, skill, or location below.`;
    ruleApplied = "openRoles === 0 (unrecognized query) -> NO_MATCH";
  } else if (
    openRoles < cookedRoleFloor ||
    breadthPct < cookedBreadthFloor ||
    demandScore <= 52
  ) {
    verdict = "COOKED";
    verdictLabel = "COOKED";
    verdictSummary = `Only ${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards (${shareOfIndexPct}% of index), with ${aiRequiredPct}% citing AI and ${seniorPlusPct}% at Senior+.`;
    ruleApplied = `openRoles < ${cookedRoleFloor} || breadthPct < ${cookedBreadthFloor}% || demandScore <= 52 -> COOKED`;
  } else if (
    meta.roleId === "ai-ml-engineer" ||
    (demandScore >= 82 && openRoles >= hiringRoleFloor && breadthPct >= hiringBreadthFloor)
  ) {
    verdict = "HIRING";
    verdictLabel = "HIRING";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards, with ${aiRequiredPct}% citing AI, LLM, or agents and ${seniorPlusPct}% at Senior+.`;
    ruleApplied = `ai-ml-engineer || (demandScore >= 82 && openRoles >= ${hiringRoleFloor} && breadthPct >= ${hiringBreadthFloor}%) -> HIRING`;
  } else if (aiRequiredPct >= 45) {
    verdict = "AI-SHIFTED";
    verdictLabel = "AI-SHIFTED";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards, but ${aiRequiredPct}% cite AI, LLM, or agents and ${seniorPlusPct}% filter for Senior+.`;
    ruleApplied = "demandScore 53-81 && aiRequiredPct >= 45 -> AI-SHIFTED";
  } else {
    verdict = "HIRING";
    verdictLabel = "HIRING";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards (${fresh30dPct}% updated in the last 30 days).`;
    ruleApplied = "demandScore >= 53 && aiRequiredPct < 45 -> HIRING";
  }

  const topCompanies = Array.from(companyMap.values())
    .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company))
    .slice(0, 8);

  const topDepartments: CountItem[] = Array.from(deptCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => ({ name, count, pct: pct(count, openRoles) }));

  const sampleJobs = pickDiverseSampleJobs(matched, meta.sampleLimit ?? 8);

  const topSkillsToUnlock: CountItem[] = Array.from(skillCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => ({ name, count, pct: pct(count, openRoles) }));

  const aiTermsTop: CountItem[] = Array.from(aiTermCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => ({ name, count, pct: pct(count, openRoles) }));

  return {
    query: meta.query,
    normalizedRole: meta.normalizedRole,
    entityKind: meta.entityKind,
    companyKey: meta.companyKey,
    companyAts: meta.companyAts,
    companyToken: meta.companyToken,
    skillFilter: meta.skillFilter,
    aiTermFilter: meta.aiTermFilter,
    locationFilter: meta.locationFilter,
    roleId: meta.roleId,
    matchStrategy: meta.matchStrategy,
    openRoles,
    companiesHiring,
    totalBoards: meta.totalBoards,
    totalIndexJobs: meta.totalIndexJobs,
    shareOfIndexPct,
    aiRequiredCount,
    aiRequiredPct,
    seniorPlusCount,
    seniorPlusPct,
    juniorEntryCount,
    juniorEntryPct,
    fresh7dCount,
    fresh7dPct,
    fresh30dCount,
    fresh30dPct,
    demandScore,
    verdict,
    verdictLabel,
    verdictSummary,
    formulaBreakdown: {
      volumeComponent,
      breadthComponent,
      freshnessComponent,
      weights: { volume: 0.5, breadth: 0.35, freshness: 0.15 },
      ruleApplied,
    },
    topCompanies,
    topDepartments,
    sampleJobs,
    topSkillsToUnlock,
    aiTermsTop,
  };
}

export function analyzeRole(
  query: string,
  index: LiveJobsIndex,
  now = new Date(),
): RoleAnalysisResult {
  const trimmed = query.trim();
  const physicalTrade = detectPhysicalTrade(trimmed);
  const def = resolveRoleDefinition(trimmed);

  let matched: IndexedJob[] = [];
  let matchStrategy: RoleAnalysisResult["matchStrategy"] = "fuzzy";
  let normalizedRole = trimmed || "All Roles";
  let entityKind: EntityKind = "role";

  if (def) {
    matchStrategy = "taxonomy";
    normalizedRole = def.label;
    matched = index.jobs.filter((job) => matchesRoleDefinition(job, def));
  } else if (trimmed) {
    matched = index.jobs.filter((job) => fuzzyMatchJob(job, trimmed));
    if (physicalTrade && matched.length <= 10) {
      matchStrategy = "physical_trade";
      normalizedRole = physicalTrade;
      entityKind = "physical_trade";
    } else if (matched.length === 0) {
      matchStrategy = "no_match";
      entityKind = "keyword";
    }
  }

  return computeMetricsFromMatched(matched, {
    query: trimmed,
    normalizedRole,
    entityKind,
    matchStrategy,
    totalBoards: index.successfulBoards || index.totalBoards || 136,
    totalIndexJobs: index.totalJobs || index.jobs.length,
    now,
    physicalTrade,
    roleId: def?.id,
  });
}

export function buildBenchmarkLeaderboard(
  index: LiveJobsIndex,
  now = new Date(),
): RoleAnalysisResult[] {
  return BENCHMARK_QUERIES.map((q) => analyzeRole(q, index, now)).sort(
    (a, b) => b.demandScore - a.demandScore || b.openRoles - a.openRoles,
  );
}
