import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeRole } from "@/lib/analyzer";
import type { RoleAnalysisResult, VerdictCode } from "@/lib/analyzer";
import type { AtsSourceSummary, LiveJobsIndex } from "@/lib/greenhouse";
import { DemandDial } from "./DemandDial";
import { downloadReceiptPng } from "@/lib/receiptCanvas";

export interface CommunitySummary {
  totalChecks: number;
  checksByRole: Record<string, number>;
  recentChecks: Array<{
    query: string;
    normalizedRole: string;
    verdict: VerdictCode;
    openRoles: number;
    checkedAt: string;
  }>;
}

export interface BoardListItem {
  token: string;
  company: string;
  count: number;
}

interface HiringOrCookedAppProps {
  initialAnalysis: RoleAnalysisResult;
  initialLeaderboard: RoleAnalysisResult[];
  initialPresets: Record<string, RoleAnalysisResult>;
  initialCommunity: CommunitySummary;
  meta: {
    fetchedAtUtc: string;
    fetchedAtEt: string;
    totalBoards: number;
    totalJobs: number;
    sources: AtsSourceSummary[];
  };
  boards: BoardListItem[];
}

const QUICK_CHIPS: Array<{ label: string; query: string }> = [
  { label: "Frontend Dev", query: "Frontend Dev" },
  { label: "Product Designer", query: "Product Designer" },
  { label: "Copywriter", query: "Copywriter" },
  { label: "Video Editor", query: "Video Editor" },
  { label: "Product Manager", query: "Product Manager" },
  { label: "Junior Dev", query: "Junior Engineer" },
  { label: "AI / ML Engineer", query: "AI / ML Engineer" },
  { label: "Recruiter", query: "Recruiter" },
  { label: "QA Engineer", query: "QA Engineer" },
  { label: "Plumber", query: "Plumber" },
];

const VERDICT_STYLES: Record<
  VerdictCode,
  { ink: string; bg: string; border: string; bar: string }
> = {
  HIRING: {
    ink: "#0F7A4A",
    bg: "#E8F5EE",
    border: "#0F7A4A",
    bar: "#0F7A4A",
  },
  "AI-SHIFTED": {
    ink: "#A35D00",
    bg: "#FDF4E3",
    border: "#A35D00",
    bar: "#E09100",
  },
  COOKED: {
    ink: "#D93218",
    bg: "#FDECE9",
    border: "#D93218",
    bar: "#D93218",
  },
  SAFE_PHYSICAL: {
    ink: "#1D4ED8",
    bg: "#EAF0FD",
    border: "#1D4ED8",
    bar: "#1D4ED8",
  },
};

function formatShortEtDate(iso: string): string {
  if (!iso) return "Recent";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Recent";
  return (
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
    }).format(d) + " ET"
  );
}

export function HiringOrCookedApp({
  initialAnalysis,
  initialLeaderboard,
  initialPresets,
  initialCommunity,
  meta,
  boards,
}: HiringOrCookedAppProps) {
  const [query, setQuery] = useState<string>("Frontend Dev");
  const [analysis, setAnalysis] = useState<RoleAnalysisResult>(initialAnalysis);
  const [leaderboard] = useState<RoleAnalysisResult[]>(initialLeaderboard);
  const [community, setCommunity] = useState<CommunitySummary>(initialCommunity);
  const [activeTab, setActiveTab] = useState<"index" | "community">("index");
  const [loading, setLoading] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const methodologyRef = useRef<HTMLDetailsElement | null>(null);
  const topAnchorRef = useRef<HTMLDivElement | null>(null);
  const liveIndexPromiseRef = useRef<Promise<LiveJobsIndex> | null>(null);

  const loadLiveIndex = useCallback((): Promise<LiveJobsIndex> => {
    if (!liveIndexPromiseRef.current) {
      liveIndexPromiseRef.current = fetch("/data/live-jobs-index.json").then(
        async (res) => {
          if (!res.ok) {
            liveIndexPromiseRef.current = null;
            throw new Error("Could not load live 4-ATS index.");
          }
          return (await res.json()) as LiveJobsIndex;
        },
      );
    }
    return liveIndexPromiseRef.current;
  }, []);

  // Load live global D1 community counts on initial mount
  useEffect(() => {
    let active = true;
    fetch("/api/leaderboard", { cache: "no-store" })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ community?: CommunitySummary }>)
          : null,
      )
      .then((data) => {
        if (active && data?.community) {
          setCommunity(data.community);
        }
      })
      .catch(() => {
        // Keep honest 0 fallback if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const runRoleCheck = useCallback(
    async (
      rawRole: string,
      opts: { record?: boolean; scrollTop?: boolean; updateUrl?: boolean } = {},
    ) => {
      const cleaned = rawRole.trim();
      if (!cleaned) return;
      setLoading(true);
      setErrorMsg(null);
      setQuery(cleaned);

      try {
        const presetHit = initialPresets[cleaned.toLowerCase()];
        let nextAnalysis: RoleAnalysisResult;
        if (presetHit) {
          nextAnalysis = presetHit;
        } else {
          const idx = await loadLiveIndex();
          const snapNow = new Date(idx.fetchedAtUtc || Date.now());
          nextAnalysis = analyzeRole(cleaned, idx, snapNow);
        }

        setAnalysis(nextAnalysis);

        if (opts.updateUrl !== false && typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.set("role", cleaned);
          window.history.replaceState({}, "", url.toString());
        }

        if (opts.scrollTop && topAnchorRef.current) {
          topAnchorRef.current.scrollIntoView({ behavior: "smooth" });
        }

        if (opts.record !== false) {
          fetch("/api/check", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              query: cleaned,
              normalizedRole: nextAnalysis.normalizedRole,
              verdict: nextAnalysis.verdict,
              openRoles: nextAnalysis.openRoles,
            }),
          })
            .then((r) =>
              r.ok
                ? (r.json() as Promise<{ community?: CommunitySummary }>)
                : null,
            )
            .then((d) => {
              if (d?.community) {
                setCommunity(d.community);
              }
            })
            .catch(() => {
              // Non-blocking D1 telemetry update
            });
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Lookup failed.");
      } finally {
        setLoading(false);
      }
    },
    [initialPresets, loadLiveIndex],
  );

  // Sync ?role= URL param on initial mount without inflating community count
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlRole = params.get("role");
    if (urlRole && urlRole.trim()) {
      void runRoleCheck(urlRole.trim(), { record: false, updateUrl: false });
    }
  }, [runRoleCheck]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runRoleCheck(query, { record: true, updateUrl: true });
  };

  const handleMethodologyJump = () => {
    if (methodologyRef.current) {
      methodologyRef.current.open = true;
      methodologyRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      await downloadReceiptPng(analysis, meta.fetchedAtEt);
    } finally {
      setDownloading(false);
    }
  };

  const shareUrl = useMemo(() => {
    const toolUrl = "https://jobgtm.motionviz.workers.dev";
    const text =
      analysis.verdict === "SAFE_PHYSICAL" && analysis.openRoles === 0
        ? `${analysis.normalizedRole}: ${analysis.verdictLabel}. 0 open roles across ${meta.totalBoards} company boards on 4 ATS. Physical trades sit outside software automation.\n\nCheck your role live:`
        : `${analysis.normalizedRole}: ${analysis.verdictLabel} (${analysis.demandScore}/100).\n${analysis.openRoles.toLocaleString("en-US")} live openings across ${analysis.companiesHiring}/${meta.totalBoards} company boards (4 ATS), ${analysis.aiRequiredPct}% cite AI/LLM/agents, ${analysis.seniorPlusPct}% Senior+.\n\nCheck your role live:`;
    return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(toolUrl)}`;
  }, [analysis, meta.totalBoards]);

  const vStyle = VERDICT_STYLES[analysis.verdict];
  const isZeroSafe =
    analysis.verdict === "SAFE_PHYSICAL" && analysis.openRoles === 0;
  const topCompanies = analysis.topCompanies.slice(0, 6);
  const maxCompCount = topCompanies[0]?.count || 1;
  const sampleJobs = analysis.sampleJobs.slice(0, 5);
  const skills = analysis.topSkillsToUnlock.slice(0, 6);

  const communityRows = useMemo(() => {
    const latestByRole = new Map<
      string,
      { verdict: VerdictCode; openRoles: number }
    >();
    for (const item of community.recentChecks) {
      if (!latestByRole.has(item.normalizedRole)) {
        latestByRole.set(item.normalizedRole, {
          verdict: item.verdict,
          openRoles: item.openRoles,
        });
      }
    }
    return Object.entries(community.checksByRole)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([role, checks]) => ({
        role,
        checks,
        openRoles: latestByRole.get(role)?.openRoles ?? 0,
        verdict: latestByRole.get(role)?.verdict ?? ("AI-SHIFTED" as VerdictCode),
      }));
  }, [community]);

  return (
    <div ref={topAnchorRef} className="min-h-screen bg-[#F5F4F0] text-[#111111]">
      {/* A. Minimal Utility Header Bar (56px) */}
      <header className="h-[56px] w-full border-b border-[#D8D5CC] bg-[#F5F4F0]">
        <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between gap-2 px-4 sm:px-8">
          <div className="flex items-center gap-3 shrink-0">
            <span
              data-testid="header-wordmark"
              className="font-mono-tech text-[11px] min-[375px]:text-[12px] sm:text-[13px] font-semibold uppercase tracking-[0.05em] sm:tracking-[0.08em] text-[#111111] whitespace-nowrap shrink-0"
            >
              HIRING OR COOKED
            </span>
            <span className="hidden sm:inline font-mono-tech text-[11px] font-medium uppercase tracking-[0.08em] text-[#8C8980] whitespace-nowrap">
              INDEX 01
            </span>
          </div>

          <button
            type="button"
            data-testid="header-telemetry-pill"
            onClick={handleMethodologyJump}
            className="instrument-btn inline-flex items-center gap-1.5 sm:gap-2 shrink-0 border border-[#D8D5CC] bg-[#FFFFFF] px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-[2px] hover:border-[#111111]"
            title={`View methodology and live ${meta.totalBoards}-board 4-ATS timestamp`}
          >
            <span className="live-dot h-[6px] w-[6px] rounded-full bg-[#0F7A4A] shrink-0" />
            <span className="font-mono-tech text-[9.5px] min-[375px]:text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.03em] sm:tracking-[0.04em] text-[#111111] whitespace-nowrap">
              <span className="hidden sm:inline">
                4 ATS · {meta.totalBoards} BOARDS ·{" "}
                {meta.totalJobs.toLocaleString("en-US")} LIVE ROLES · ET
              </span>
              <span className="sm:hidden">
                {meta.totalBoards} BOARDS ·{" "}
                {meta.totalJobs.toLocaleString("en-US")}
              </span>
            </span>
          </button>
        </div>
      </header>

      {/* Main Architectural Column (max-w 1120px) */}
      <main className="mx-auto max-w-[1120px] px-5 sm:px-8">
        {/* B. Compact Editorial Hero + Search Instrument */}
        <section className="pt-5 pb-4 sm:pt-7 sm:pb-5">
          <h1 className="text-[32px] sm:text-[44px] font-bold leading-[1.04] tracking-[-0.038em] text-[#111111]">
            Is your job hiring or cooked?
          </h1>
          <p className="mt-2 text-[15px] sm:text-[17px] font-normal leading-[1.42] tracking-[-0.01em] text-[#57554E]">
            Live open roles, AI mentions, and senior squeeze across{" "}
            {meta.totalBoards} company boards on Greenhouse, Ashby, Lever, and
            SmartRecruiters.
          </p>

          {/* Unified Tactile Search Bar */}
          <form
            onSubmit={handleSubmit}
            className="mt-4 flex flex-col sm:flex-row gap-2 sm:gap-0"
          >
            <div className="relative flex-1">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type any job title (e.g. Frontend Dev, Copywriter, Plumber)..."
                aria-label="Job title to check"
                className="instrument-input h-[54px] w-full rounded-[2px] sm:rounded-r-none border-[1.5px] border-[#111111] bg-[#FFFFFF] pl-[18px] pr-10 text-[17px] font-medium text-[#111111] placeholder:text-[#8C8980]"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center font-mono-tech text-[15px] text-[#8C8980] hover:text-[#111111]"
                >
                  x
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loading || query.trim().length === 0}
              className="instrument-btn h-[54px] shrink-0 rounded-[2px] sm:rounded-l-none bg-[#111111] px-7 font-mono-tech text-[13px] font-semibold uppercase tracking-[0.06em] text-[#F5F4F0] hover:bg-[#2A2925] disabled:opacity-50"
            >
              {loading ? "CHECKING..." : "Check Reality"}
            </button>
          </form>

          {/* 10 Quick-Test Chips */}
          <div className="mt-3 flex flex-wrap gap-[6px]">
            {QUICK_CHIPS.map((chip) => {
              const isSelected =
                analysis.normalizedRole.toLowerCase() ===
                  chip.label.toLowerCase() ||
                query.trim().toLowerCase() === chip.query.toLowerCase() ||
                query.trim().toLowerCase() === chip.label.toLowerCase();
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() =>
                    void runRoleCheck(chip.query, {
                      record: true,
                      updateUrl: true,
                    })
                  }
                  className={`instrument-btn h-[30px] rounded-[2px] border px-[11px] font-mono-tech text-[12px] font-medium ${
                    isSelected
                      ? "border-[#111111] bg-[#111111] text-[#F5F4F0]"
                      : "border-[#D8D5CC] bg-transparent text-[#57554E] hover:border-[#111111] hover:bg-[#FFFFFF] hover:text-[#111111]"
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <p className="mt-3 font-mono-tech text-[12px] text-[#D93218]">
              {errorMsg}
            </p>
          )}
        </section>

        {/* C. Instant Verdict Result Panel */}
        <section
          aria-live="polite"
          className="mt-2 rounded-[2px] border border-[#111111] bg-[#FFFFFF]"
          style={{ borderTopWidth: "3px", borderTopColor: vStyle.ink }}
        >
          {/* 1. Top Verdict Band */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] items-center gap-6 border-b border-[#D8D5CC] px-5 py-5 sm:px-7 sm:py-6">
            <div className="min-w-0">
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#8C8980]">
                ROLE REALITY CHECK · {analysis.normalizedRole.toUpperCase()}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <span
                  data-testid="verdict-stamp"
                  className="inline-flex items-center gap-2 rounded-[2px] border-[1.5px] px-3 py-1.5 font-mono-tech text-[16px] sm:text-[20px] font-semibold uppercase leading-none tracking-[0.08em]"
                  style={{
                    borderColor: vStyle.border,
                    backgroundColor: vStyle.bg,
                    color: vStyle.ink,
                  }}
                >
                  <span
                    className="h-[6px] w-[6px] rounded-full shrink-0"
                    style={{ backgroundColor: vStyle.ink }}
                  />
                  {analysis.verdictLabel}
                </span>
              </div>

              <p className="mt-3 text-[16px] sm:text-[18px] font-medium leading-[1.38] tracking-[-0.01em] text-[#111111]">
                {analysis.verdictSummary}
              </p>
            </div>

            <DemandDial score={analysis.demandScore} verdict={analysis.verdict} />
          </div>

          {/* 2. Flush 4-Column Hairline KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#D8D5CC]">
            {/* Cell 01 */}
            <div className="p-4 sm:p-5 border-b lg:border-b-0 border-r border-[#D8D5CC]">
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                01 LIVE OPEN ROLES
              </div>
              <div className="tabular mt-2 text-[28px] sm:text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-[#111111]">
                {analysis.openRoles.toLocaleString("en-US")}
              </div>
              <div className="font-mono-tech mt-2 text-[11px] sm:text-[12px] font-medium text-[#57554E]">
                {analysis.shareOfIndexPct}% of{" "}
                {analysis.totalIndexJobs.toLocaleString("en-US")} live roles
              </div>
            </div>

            {/* Cell 02 */}
            <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[#D8D5CC]">
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                02 AI / LLM MENTION RATE
              </div>
              <div className="tabular mt-2 text-[28px] sm:text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-[#111111]">
                {isZeroSafe ? "N/A" : `${analysis.aiRequiredPct}%`}
              </div>
              <div className="font-mono-tech mt-2 text-[11px] sm:text-[12px] font-medium text-[#57554E]">
                {isZeroSafe
                  ? "Not tracked on software ATS boards"
                  : `${analysis.aiRequiredCount.toLocaleString("en-US")} posts cite AI, LLM, or agents`}
              </div>
            </div>

            {/* Cell 03 */}
            <div className="p-4 sm:p-5 border-r border-[#D8D5CC]">
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                03 SENIOR+ SQUEEZE
              </div>
              <div className="tabular mt-2 text-[28px] sm:text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-[#111111]">
                {isZeroSafe ? "N/A" : `${analysis.seniorPlusPct}%`}
              </div>
              <div className="font-mono-tech mt-2 text-[11px] sm:text-[12px] font-medium text-[#57554E]">
                {isZeroSafe
                  ? "Not tracked on software ATS boards"
                  : `${analysis.seniorPlusPct}% Senior+ · ${analysis.juniorEntryPct}% Junior`}
              </div>
              {!isZeroSafe && (
                <div className="mt-2 flex h-[4px] w-full overflow-hidden bg-[#ECEAE3]">
                  <div
                    className="h-full bg-[#111111]"
                    style={{ width: `${Math.min(100, analysis.seniorPlusPct)}%` }}
                  />
                  <div
                    className="h-full bg-[#C8C4B8]"
                    style={{ width: `${Math.min(100, analysis.juniorEntryPct)}%` }}
                  />
                </div>
              )}
            </div>

            {/* Cell 04 */}
            <div className="p-4 sm:p-5">
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                04 7-DAY FRESHNESS
              </div>
              <div className="tabular mt-2 text-[28px] sm:text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-[#111111]">
                {isZeroSafe ? "N/A" : `${analysis.fresh7dPct}%`}
              </div>
              <div className="font-mono-tech mt-2 text-[11px] sm:text-[12px] font-medium text-[#57554E]">
                {isZeroSafe
                  ? "Not tracked on software ATS boards"
                  : `${analysis.fresh7dCount.toLocaleString("en-US")} in 7d · ${analysis.fresh30dPct}% in 30d`}
              </div>
            </div>
          </div>

          {/* 3. Evidence Split Band (5fr / 7fr) */}
          <div className="grid grid-cols-1 lg:grid-cols-[5fr_7fr] border-b border-[#D8D5CC]">
            {/* Left: Top Hiring Boards */}
            <div className="p-5 sm:px-6 sm:py-5 border-b lg:border-b-0 lg:border-r border-[#D8D5CC]">
              <div className="flex items-center justify-between pb-3">
                <span className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                  TOP HIRING BOARDS
                </span>
                <span className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#8C8980]">
                  OPENINGS
                </span>
              </div>

              {topCompanies.length === 0 ? (
                <p className="py-4 font-mono-tech text-[12px] text-[#8C8980]">
                  0 matching openings across {meta.totalBoards} tech Greenhouse
                  boards.
                </p>
              ) : (
                <div className="divide-y divide-[#ECEAE3]">
                  {topCompanies.map((comp) => (
                    <div
                      key={comp.boardToken}
                      className="flex h-[34px] items-center gap-3"
                    >
                      <span className="w-[120px] sm:w-[136px] shrink-0 truncate text-[14px] font-medium text-[#111111]">
                        {comp.company}
                      </span>
                      <div className="h-[4px] flex-1 bg-[#ECEAE3]">
                        <div
                          className="h-full bg-[#111111]"
                          style={{
                            width: `${Math.max(4, Math.round((comp.count / maxCompCount) * 100))}%`,
                          }}
                        />
                      </div>
                      <span className="font-mono-tech w-10 text-right text-[13px] font-semibold text-[#111111]">
                        {comp.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Top 5 Live Clickable Greenhouse Openings */}
            <div className="p-5 sm:px-6 sm:py-5">
              <div className="flex items-center justify-between pb-3">
                <span className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                  LIVE VERIFIED OPENINGS (4 ATS)
                </span>
                <span className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#8C8980]">
                  DIRECT LINKS ↗
                </span>
              </div>

              {sampleJobs.length === 0 ? (
                <p className="py-4 font-mono-tech text-[12px] text-[#8C8980]">
                  No direct postings found on these {meta.totalBoards} tech ATS
                  boards for this title.
                </p>
              ) : (
                <div className="divide-y divide-[#ECEAE3]">
                  {sampleJobs.map((job) => (
                    <a
                      key={`${job.company}-${job.id}`}
                      href={job.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group block py-2.5 first:pt-1 last:pb-1"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[14px] font-semibold leading-[1.3] text-[#111111] group-hover:underline decoration-[1.5px] underline-offset-2">
                          {job.title}
                        </span>
                        <span className="font-mono-tech text-[12px] text-[#57554E] group-hover:text-[#111111] shrink-0">
                          ↗
                        </span>
                      </div>
                      <div className="font-mono-tech mt-0.5 text-[11px] font-medium text-[#57554E]">
                        {job.company} · {job.ats} · {job.location} · Updated{" "}
                        {formatShortEtDate(job.updatedAt)}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. Survival Lever + Methodology Disclosure */}
          <div className="px-5 py-4 sm:px-6 sm:py-[18px] border-b border-[#D8D5CC]">
            <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
              SURVIVAL LEVER · SKILLS UNLOCKING MORE ROLES
            </div>

            {skills.length === 0 ? (
              <p className="mt-2 font-mono-tech text-[12px] text-[#8C8980]">
                Hands-on licensed trade outside software skill tags.
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {skills.map((sk) => (
                  <span
                    key={sk.name}
                    className="font-mono-tech rounded-[2px] border border-[#D8D5CC] bg-[#F5F4F0] px-2.5 py-1 text-[12px] font-medium text-[#111111]"
                  >
                    {sk.name} · {sk.pct}%
                  </span>
                ))}
              </div>
            )}

            <details
              ref={methodologyRef}
              id="methodology-drawer"
              className="mt-4"
            >
              <summary className="flex cursor-pointer items-center justify-between border border-[#D8D5CC] bg-[#F5F4F0] px-3.5 py-2.5 font-mono-tech text-[12px] font-medium text-[#111111] hover:border-[#111111]">
                <span>
                  Methodology &amp; Formula (4 Live ATS · {meta.totalBoards}{" "}
                  Company Boards)
                </span>
                <span className="drawer-plus font-mono-tech text-[14px]">+</span>
                <span className="drawer-minus font-mono-tech text-[14px]">-</span>
              </summary>
              <div className="border-x border-b border-[#D8D5CC] bg-[#F5F4F0] px-4 py-3.5 text-[13px] leading-[1.5] text-[#57554E] space-y-3">
                {meta.sources.length > 0 && (
                  <div className="overflow-x-auto border border-[#D8D5CC] bg-[#FFFFFF]">
                    <table className="w-full border-collapse text-left font-mono-tech text-[11px]">
                      <thead>
                        <tr className="border-b border-[#D8D5CC] bg-[#F5F4F0] uppercase tracking-[0.06em] text-[#57554E]">
                          <th className="py-1.5 px-3">ATS SOURCE</th>
                          <th className="py-1.5 px-3 text-right">BOARDS</th>
                          <th className="py-1.5 px-3 text-right">LIVE ROLES</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEAE3] text-[#111111]">
                        {meta.sources.map((src) => (
                          <tr key={src.id}>
                            <td className="py-1.5 px-3 font-medium">
                              {src.label}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              {src.boards}
                            </td>
                            <td className="py-1.5 px-3 text-right font-semibold">
                              {src.jobs.toLocaleString("en-US")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p>
                  <strong className="text-[#111111]">0 to 100 Demand Index:</strong>{" "}
                  Deterministic weighted score combining log-scaled live role
                  volume (50%), company hiring breadth across {meta.totalBoards}{" "}
                  boards (35%), and 30-day posting freshness (15%). Zero LLM
                  guesswork.
                </p>
                <p>
                  <strong className="text-[#111111]">
                    AI / LLM Mention Rate:
                  </strong>{" "}
                  Strict word-boundary scan of full job titles and descriptions
                  across all 4 ATS APIs for AI, LLM, Generative AI, Machine
                  Learning, ChatGPT, Claude, Copilot, Cursor, AI Agents,
                  Agentic, Prompt Engineering, AI Tools, and Foundation Models
                  (excluding URLs, emails, and substring traps like
                  &quot;email&quot; or &quot;detail&quot;).
                </p>
                <p>
                  <strong className="text-[#111111]">Senior+ Squeeze:</strong>{" "}
                  Counts explicit Senior, Staff, Principal, Lead, Director, VP,
                  Head of, Chief, Engineering Manager, Design Manager, and Group
                  Product Manager titles. IC &quot;Manager&quot; titles (Product
                  Manager, Marketing Manager, Account Manager) classify as mid,
                  not Senior+.
                </p>
                <p className="font-mono-tech text-[11px] text-[#57554E]">
                  Snapshot verified: {meta.fetchedAtEt} · Top boards include{" "}
                  {boards
                    .slice(0, 14)
                    .map((b) => `${b.company} (${b.count})`)
                    .join(", ")}
                  , and {Math.max(0, boards.length - 14)} more.
                </p>
              </div>
            </details>
          </div>

          {/* 5. 1-Tap Share Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F5F4F0] px-5 py-3.5 sm:px-6">
            <span className="font-mono-tech text-[11px] font-medium text-[#57554E]">
              Verified live across 4 official ATS APIs · {meta.fetchedAtEt}
            </span>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={downloading}
                className="instrument-btn h-[40px] rounded-[2px] border-[1.5px] border-[#111111] bg-[#FFFFFF] px-4 font-mono-tech text-[12px] font-semibold uppercase tracking-[0.04em] text-[#111111] hover:bg-[#ECEAE3] disabled:opacity-50"
              >
                {downloading ? "RENDERING..." : "Download Receipt PNG"}
              </button>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="instrument-btn inline-flex h-[40px] items-center rounded-[2px] bg-[#111111] px-[18px] font-mono-tech text-[12px] font-semibold uppercase tracking-[0.04em] text-[#F5F4F0] hover:bg-[#2A2925]"
              >
                Share on X
              </a>
            </div>
          </div>
        </section>

        {/* D. Below-the-Fold 2-Tab Global Market Ledger */}
        <section className="mt-12 border-t-[2px] border-[#111111] pt-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4">
            <div>
              <div className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.09em] text-[#57554E]">
                GLOBAL MARKET LEDGER
              </div>
              <h2 className="mt-1 text-[22px] sm:text-[24px] font-semibold leading-[1.2] tracking-[-0.025em] text-[#111111]">
                Live Reality Across {meta.totalBoards} Tech &amp; AI Boards
              </h2>
            </div>

            {/* 2-Tab Segmented Hairline Switch */}
            <div className="inline-flex self-start sm:self-auto rounded-[2px] border-[1.5px] border-[#111111] overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveTab("index")}
                className={`instrument-btn px-3.5 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] ${
                  activeTab === "index"
                    ? "bg-[#111111] text-[#F5F4F0]"
                    : "bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F4F0]"
                }`}
              >
                Live Board Reality Index
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("community")}
                className={`instrument-btn border-l border-[#111111] px-3.5 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] ${
                  activeTab === "community"
                    ? "bg-[#111111] text-[#F5F4F0]"
                    : "bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F4F0]"
                }`}
              >
                Live Community Checks ({community.totalChecks})
              </button>
            </div>
          </div>

          {activeTab === "index" ? (
            <div className="overflow-x-auto border border-[#D8D5CC] bg-[#FFFFFF]">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#D8D5CC] bg-[#F5F4F0] font-mono-tech text-[11px] font-medium uppercase tracking-[0.06em] text-[#57554E]">
                    <th className="hidden sm:table-cell w-[44px] py-2.5 pl-4 pr-2">
                      #
                    </th>
                    <th className="py-2.5 pl-4 sm:pl-2 pr-3">ROLE</th>
                    <th className="py-2.5 px-3 text-right">LIVE ROLES</th>
                    <th className="py-2.5 px-3 text-right">AI %</th>
                    <th className="hidden md:table-cell py-2.5 px-3 text-right">
                      SENIOR+
                    </th>
                    <th className="hidden sm:table-cell py-2.5 px-3 text-right">
                      DEMAND
                    </th>
                    <th className="py-2.5 pl-3 pr-4 text-right">VERDICT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {leaderboard.map((row, idx) => {
                    const rowStyle = VERDICT_STYLES[row.verdict];
                    const isCurrent =
                      row.normalizedRole === analysis.normalizedRole;
                    return (
                      <tr
                        key={row.normalizedRole}
                        onClick={() =>
                          void runRoleCheck(row.normalizedRole, {
                            record: true,
                            scrollTop: true,
                            updateUrl: true,
                          })
                        }
                        className={`cursor-pointer transition-colors hover:bg-[#F5F4F0] ${
                          isCurrent ? "bg-[#F5F4F0]" : "bg-[#FFFFFF]"
                        }`}
                      >
                        <td className="hidden sm:table-cell font-mono-tech py-3 pl-4 pr-2 text-[12px] text-[#8C8980]">
                          {String(idx + 1).padStart(2, "0")}
                        </td>
                        <td className="py-3 pl-4 sm:pl-2 pr-3 text-[14px] sm:text-[15px] font-medium text-[#111111]">
                          {row.normalizedRole}
                        </td>
                        <td className="font-mono-tech py-3 px-3 text-right text-[13px] font-semibold text-[#111111]">
                          {row.openRoles.toLocaleString("en-US")}
                        </td>
                        <td className="font-mono-tech py-3 px-3 text-right text-[12px] text-[#57554E]">
                          {row.verdict === "SAFE_PHYSICAL" && row.openRoles === 0
                            ? "N/A"
                            : `${row.aiRequiredPct.toFixed(1)}%`}
                        </td>
                        <td className="hidden md:table-cell font-mono-tech py-3 px-3 text-right text-[12px] text-[#57554E]">
                          {row.verdict === "SAFE_PHYSICAL" && row.openRoles === 0
                            ? "N/A"
                            : `${row.seniorPlusPct.toFixed(1)}%`}
                        </td>
                        <td className="hidden sm:table-cell font-mono-tech py-3 px-3 text-right text-[12px] font-semibold text-[#111111]">
                          {row.demandScore}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right">
                          <span
                            className="inline-block rounded-[2px] border px-2 py-0.5 font-mono-tech text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.05em] whitespace-nowrap"
                            style={{
                              borderColor: rowStyle.border,
                              backgroundColor: rowStyle.bg,
                              color: rowStyle.ink,
                            }}
                          >
                            {row.verdict === "SAFE_PHYSICAL"
                              ? "SAFE"
                              : row.verdictLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="border border-[#D8D5CC] bg-[#FFFFFF]">
              {communityRows.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="font-mono-tech text-[13px] font-medium text-[#57554E]">
                    No community checks recorded yet. Test any role above to put
                    it on the board.
                  </p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#D8D5CC] bg-[#F5F4F0] font-mono-tech text-[11px] font-medium uppercase tracking-[0.06em] text-[#57554E]">
                      <th className="w-[44px] py-2.5 pl-4 pr-2">#</th>
                      <th className="py-2.5 px-3">CHECKED ROLE</th>
                      <th className="py-2.5 px-3 text-right">CHECKS</th>
                      <th className="hidden sm:table-cell py-2.5 px-3 text-right">
                        LIVE ROLES
                      </th>
                      <th className="py-2.5 pl-3 pr-4 text-right">
                        LAST VERDICT
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE3]">
                    {communityRows.map((row, idx) => {
                      const rowStyle = VERDICT_STYLES[row.verdict];
                      return (
                        <tr
                          key={row.role}
                          onClick={() =>
                            void runRoleCheck(row.role, {
                              record: false,
                              scrollTop: true,
                              updateUrl: true,
                            })
                          }
                          className="cursor-pointer hover:bg-[#F5F4F0]"
                        >
                          <td className="font-mono-tech py-3 pl-4 pr-2 text-[12px] text-[#8C8980]">
                            {String(idx + 1).padStart(2, "0")}
                          </td>
                          <td className="py-3 px-3 text-[14px] font-medium text-[#111111]">
                            {row.role}
                          </td>
                          <td className="font-mono-tech py-3 px-3 text-right text-[13px] font-semibold text-[#111111]">
                            {row.checks}
                          </td>
                          <td className="hidden sm:table-cell font-mono-tech py-3 px-3 text-right text-[12px] text-[#57554E]">
                            {row.openRoles.toLocaleString("en-US")}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right">
                            <span
                              className="inline-block rounded-[2px] border px-2 py-0.5 font-mono-tech text-[10px] font-semibold uppercase tracking-[0.05em]"
                              style={{
                                borderColor: rowStyle.border,
                                backgroundColor: rowStyle.bg,
                                color: rowStyle.ink,
                              }}
                            >
                              {row.verdict === "SAFE_PHYSICAL"
                                ? "SAFE"
                                : row.verdict}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>

        {/* E. Clean Footer (Strict MotionWiki On-Site Social Rule: X + IG + GitHub + MotionWiki ONLY) */}
        <footer className="mt-14 border-t border-[#D8D5CC] pt-6 pb-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="font-mono-tech text-[11.5px] font-medium text-[#57554E]">
            Built on open-source Job_GTM · {meta.totalBoards} verified boards
            across 4 ATS · Updated {meta.fetchedAtEt}
          </div>

          <nav
            aria-label="Footer links"
            className="flex flex-wrap lg:flex-nowrap items-center gap-x-2.5 gap-y-1 font-mono-tech text-[11.5px] font-medium text-[#111111] whitespace-nowrap"
          >
            <a
              href="https://github.com/adi0900/jobgtm"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline underline-offset-2"
            >
              GitHub (jobgtm)
            </a>
            <span className="text-[#8C8980]">·</span>
            <a
              href="https://x.com/Motion_Viz"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline underline-offset-2"
            >
              X @Motion_Viz
            </a>
            <span className="text-[#8C8980]">·</span>
            <a
              href="https://instagram.com/motion_vizofficial"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline underline-offset-2"
            >
              IG @motion_vizofficial
            </a>
            <span className="text-[#8C8980]">·</span>
            <a
              href="https://motionwiki.com/guides/open-source-content-engine?c=MV023&utm_campaign=MV023&utm_source=hiring_or_cooked"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline underline-offset-2"
            >
              MotionWiki
            </a>
          </nav>
        </footer>
      </main>
    </div>
  );
}
