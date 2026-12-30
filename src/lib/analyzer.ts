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

export type VerdictCode = "HIRING" | "AI-SHIFTED" | "COOKED" | "SAFE_PHYSICAL";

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
  company: string;
  ats: AtsPlatform;
  title: string;
  location: string;
  url: string;
  updatedAt: string;
  seniority: SeniorityTier;
  aiRequired: boolean;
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
  matchStrategy: "taxonomy" | "fuzzy" | "physical_trade";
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

  if (def) {
    matchStrategy = "taxonomy";
    normalizedRole = def.label;
    matched = index.jobs.filter((job) => matchesRoleDefinition(job, def));
  } else if (trimmed) {
    matched = index.jobs.filter((job) => fuzzyMatchJob(job, trimmed));
  }

  const totalIndexJobs = index.totalJobs || index.jobs.length;
  const totalBoards = index.successfulBoards || index.totalBoards || 136;
  const openRoles = matched.length;

  // Company counts
  const companyMap = new Map<string, CompanyHiringItem>();
  let aiRequiredCount = 0;
  let seniorPlusCount = 0;
  let juniorEntryCount = 0;
  let fresh7dCount = 0;
  let fresh30dCount = 0;

  const skillCounts = new Map<string, number>();
  const aiTermCounts = new Map<string, number>();

  const nowMs = now.getTime();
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
  const breadthPct = pct(companiesHiring, totalBoards);
  const shareOfIndexPct =
    totalIndexJobs > 0 ? round2((openRoles / totalIndexJobs) * 100) : 0;
  const aiRequiredPct = pct(aiRequiredCount, openRoles);
  const seniorPlusPct = pct(seniorPlusCount, openRoles);
  const juniorEntryPct = pct(juniorEntryCount, openRoles);
  const fresh7dPct = pct(fresh7dCount, openRoles);
  const fresh30dPct = pct(fresh30dCount, openRoles);

  // Transparent deterministic demandScore (0-100) scaled for multi-ATS index:
  // - Volume (50%): log10(openRoles + 1) / log10(2500) capped at 100
  // - Breadth (35%): companiesHiring / (totalBoards * 0.65) capped at 100
  // - Freshness (15%): fresh30dPct capped at 100
  const volumeComponent =
    openRoles === 0
      ? 0
      : Math.min(100, round1((Math.log10(openRoles + 1) / Math.log10(2500)) * 100));
  const breadthComponent =
    companiesHiring === 0
      ? 0
      : Math.min(100, round1((companiesHiring / Math.max(1, totalBoards * 0.65)) * 100));
  const freshnessComponent = Math.min(100, round1(fresh30dPct));

  const demandScore = Math.round(
    volumeComponent * 0.5 + breadthComponent * 0.35 + freshnessComponent * 0.15,
  );

  // Deterministic verdict classification (breadth-ratio aware across 136+ boards)
  let verdict: VerdictCode;
  let verdictLabel: string;
  let verdictSummary: string;
  let ruleApplied: string;

  if (physicalTrade && openRoles <= 10) {
    matchStrategy = "physical_trade";
    normalizedRole = physicalTrade;
    verdict = "SAFE_PHYSICAL";
    verdictLabel = "OFF THE RADAR · SAFE";
    verdictSummary =
      openRoles > 0
        ? `${openRoles} live site openings at ${topCompaniesPreview(companyMap)} with ${aiRequiredPct}% AI mention. Hands-on physical trades sit outside software automation.`
        : `0 openings across ${totalBoards} company boards. Physical hands-on trades sit completely outside software automation.`;
    ruleApplied = "physicalTrade && openRoles <= 10 -> SAFE_PHYSICAL";
  } else if (openRoles < 100 || breadthPct < 18 || demandScore <= 52) {
    verdict = "COOKED";
    verdictLabel = "COOKED";
    verdictSummary = `Only ${openRoles} live roles across ${companiesHiring}/${totalBoards} boards (${shareOfIndexPct}% of index), with ${aiRequiredPct}% citing AI and ${seniorPlusPct}% at Senior+.`;
    ruleApplied = "openRoles < 100 || breadthPct < 18% || demandScore <= 52 -> COOKED";
  } else if (
    def?.id === "ai-ml-engineer" ||
    (demandScore >= 85 && openRoles >= 350 && breadthPct >= 40)
  ) {
    verdict = "HIRING";
    verdictLabel = "HIRING";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring}/${totalBoards} boards, with ${aiRequiredPct}% citing AI, LLM, or agents and ${seniorPlusPct}% at Senior+.`;
    ruleApplied =
      "ai-ml-engineer || (demandScore >= 85 && openRoles >= 350 && breadthPct >= 40%) -> HIRING";
  } else if (aiRequiredPct >= 45) {
    verdict = "AI-SHIFTED";
    verdictLabel = "AI-SHIFTED";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring}/${totalBoards} boards, but ${aiRequiredPct}% cite AI, LLM, or agents and ${seniorPlusPct}% filter for Senior+.`;
    ruleApplied = "demandScore 50-84 && aiRequiredPct >= 45 -> AI-SHIFTED";
  } else {
    verdict = "HIRING";
    verdictLabel = "HIRING";
    verdictSummary = `${openRoles.toLocaleString("en-US")} live roles across ${companiesHiring}/${totalBoards} boards (${fresh30dPct}% updated in the last 30 days).`;
    ruleApplied = "demandScore >= 50 && aiRequiredPct < 45 -> HIRING";
  }

  const topCompanies = Array.from(companyMap.values())
    .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company))
    .slice(0, 8);

  const sampleJobs: SampleJobItem[] = [...matched]
    .sort((a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt))
    .slice(0, 6)
    .map((j) => ({
      id: j.id,
      company: j.company,
      ats: j.ats || "Greenhouse",
      title: j.title,
      location: j.location,
      url: j.url,
      updatedAt: j.updatedAt,
      seniority: j.seniority,
      aiRequired: j.aiRequired,
    }));

  const topSkillsToUnlock: CountItem[] = Array.from(skillCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([name, count]) => ({ name, count, pct: pct(count, openRoles) }));

  const aiTermsTop: CountItem[] = Array.from(aiTermCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([name, count]) => ({ name, count, pct: pct(count, openRoles) }));

  return {
    query: trimmed,
    normalizedRole,
    matchStrategy,
    openRoles,
    companiesHiring,
    totalBoards,
    totalIndexJobs,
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
    sampleJobs,
    topSkillsToUnlock,
    aiTermsTop,
  };
}

export function buildBenchmarkLeaderboard(
  index: LiveJobsIndex,
  now = new Date(),
): RoleAnalysisResult[] {
  return BENCHMARK_QUERIES.map((q) => analyzeRole(q, index, now)).sort(
    (a, b) => b.demandScore - a.demandScore || b.openRoles - a.openRoles,
  );
}
