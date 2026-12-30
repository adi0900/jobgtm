import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Command,
  Download,
  Loader2,
  Radio,
  Search,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { RoleAnalysisResult, SampleJobItem } from "../lib/analyzer";
import type { AtsPlatform, AtsSourceSummary } from "../lib/greenhouse";
import {
  atsShortBadge,
  DEFAULT_EXPLORER_FILTERS,
  loadCompactIndexProgressive,
  materializeJob,
  queryExplorerJobs,
  type ExplorerFilters,
  type HydratedCompactIndex,
} from "../lib/compactIndex";
import {
  getAutocompleteSuggestions,
  resolveAndAnalyzeCompact,
  type AutocompleteItem,
} from "../lib/resolver";
import { renderReceiptPng } from "../lib/receiptCanvas";
import { MarketRadar, verdictColor } from "./MarketRadar";
import { JobExplorer } from "./JobExplorer";
import {
  BoardDirectory,
  type BoardDirectoryRow,
  type LiveBoardProof,
} from "./BoardDirectory";
import { RoleComparator } from "./RoleComparator";
import { JobVerifyDrawer, type LiveJobProof } from "./JobVerifyDrawer";

export interface CommunitySummary {
  totalChecks: number;
  checksByRole: Record<string, number>;
  recentChecks: Array<{
    query: string;
    normalizedRole: string;
    verdict: string;
    openRoles: number;
    checkedAt: string;
  }>;
}

export interface AppMeta {
  fetchedAtUtc: string;
  fetchedAtEt: string;
  totalBoards: number;
  totalJobs: number;
  globalAiCount: number;
  globalAiPct: number;
  globalSeniorCount: number;
  globalSeniorPct?: number;
  globalJuniorCount: number;
  globalJuniorPct?: number;
  globalFresh7dCount?: number;
  globalFresh7dPct?: number;
  globalRemoteCount?: number;
  sources: AtsSourceSummary[];
}

interface HiringOrCookedAppProps {
  globalAnalysis: RoleAnalysisResult;
  initialLiveFeed: SampleJobItem[];
  initialLeaderboard: RoleAnalysisResult[];
  presetAliases: Record<string, string>;
  initialCommunity: CommunitySummary;
  meta: AppMeta;
  boards: BoardDirectoryRow[];
}

type WorkspaceTab = "radar" | "explorer" | "boards" | "compare";

const ROLE_CHIPS = [
  { label: "Software Engineer", query: "Software Engineer" },
  { label: "AI / ML Engineer", query: "AI / ML Engineer" },
  { label: "Frontend Engineer", query: "Frontend Engineer" },
  { label: "Product Designer", query: "Product Designer" },
  { label: "Product Manager", query: "Product Manager" },
  { label: "Sales", query: "Account Executive / Sales" },
  { label: "Marketing", query: "Marketing Manager" },
  { label: "Video Editor", query: "Motion / Video Editor" },
  { label: "Copywriter", query: "Copywriter / Content Writer" },
  { label: "Plumber", query: "Plumber" },
];

const SUGGESTED_FALLBACKS = [
  "OpenAI",
  "SpaceX",
  "Anthropic",
  "Software Engineer",
  "Frontend Engineer",
  "Product Designer",
  "Claude",
  "Remote",
  "Plumber",
];

function formatShortEt(iso: string): string {
  if (!iso) return "Recent";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "Recent";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "2-digit",
  }).format(new Date(ms));
}

function formatCompactJobs(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

export const HiringOrCookedApp: React.FC<HiringOrCookedAppProps> = ({
  globalAnalysis,
  initialLiveFeed,
  initialLeaderboard,
  presetAliases,
  initialCommunity,
  meta,
  boards: initialBoards,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("radar");
  const [activeQuery, setActiveQuery] = useState<string>("");
  const [queryInput, setQueryInput] = useState<string>("");
  const [analysis, setAnalysis] = useState<RoleAnalysisResult>(globalAnalysis);
  const [community, setCommunity] = useState<CommunitySummary>(initialCommunity);

  // Sharded v3 progressive index state
  const [compactIndex, setCompactIndex] = useState<HydratedCompactIndex | null>(null);
  const [loadedJobsCount, setLoadedJobsCount] = useState<number>(0);
  const [loadingIndex, setLoadingIndex] = useState<boolean>(false);

  // Command palette / inline autocomplete
  const [acOpen, setAcOpen] = useState(false);
  const [acCursor, setAcCursor] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const inlineFeedRef = useRef<HTMLDivElement>(null);

  // Homepage Inline Live Feed filters
  const [inlineQ, setInlineQ] = useState("");
  const [inlineAts, setInlineAts] = useState<"ALL" | AtsPlatform>("ALL");
  const [inlineAiOnly, setInlineAiOnly] = useState(false);
  const [inlineRemoteOnly, setInlineRemoteOnly] = useState(false);
  const [inlineFresh7d, setInlineFresh7d] = useState(false);
  const [inlineSeniority, setInlineSeniority] = useState<
    "ALL" | "senior_plus" | "junior"
  >("ALL");
  const [inlinePage, setInlinePage] = useState(1);

  // Full Explorer filters
  const [explorerFilters, setExplorerFilters] = useState<ExplorerFilters>({
    ...DEFAULT_EXPLORER_FILTERS,
  });

  // Comparator state
  const [compareA, setCompareA] = useState("AI / ML Engineer");
  const [compareB, setCompareB] = useState("Frontend Engineer");

  // Live Proof Drawer & Caches
  const [selectedJob, setSelectedJob] = useState<SampleJobItem | null>(null);
  const [jobProofCache, setJobProofCache] = useState<Record<string, LiveJobProof>>({});
  const [boardProofCache, setBoardProofCache] = useState<Record<string, LiveBoardProof>>({});
  const [pingingConsoleBoard, setPingingConsoleBoard] = useState(false);

  // Ledger sub-tab (20 Benchmarks vs Live Community Checks)
  const [ledgerTab, setLedgerTab] = useState<"benchmark" | "community">("benchmark");
  const [exportingPng, setExportingPng] = useState(false);

  const isGlobalMode = activeQuery === "";

  // Leaderboard quick lookup map
  const leaderboardByLower = useMemo(() => {
    const m = new Map<string, RoleAnalysisResult>();
    for (const row of initialLeaderboard) {
      m.set(row.normalizedRole.toLowerCase(), row);
    }
    return m;
  }, [initialLeaderboard]);

  const lookupPreset = useCallback(
    (q: string): RoleAnalysisResult | null => {
      const k = q.trim().toLowerCase();
      const direct = leaderboardByLower.get(k);
      if (direct) return direct;
      const mapped = presetAliases[k];
      if (mapped) return leaderboardByLower.get(mapped.toLowerCase()) || null;
      return null;
    },
    [leaderboardByLower, presetAliases],
  );

  // Full board list: starts with top 200 boards at t=0ms, expands to all 2,986 once manifest hydrates
  const allBoards = useMemo<BoardDirectoryRow[]>(() => {
    if (!compactIndex) return initialBoards;
    return compactIndex.boards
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
      .sort((a, b) => b.count - a.count);
  }, [compactIndex, initialBoards]);

  // Progressive parallel HTTP/3 shard preload
  const ensureCompactIndex = useCallback(async (): Promise<HydratedCompactIndex> => {
    if (compactIndex && compactIndex.fullyLoaded) return compactIndex;
    setLoadingIndex(true);
    try {
      const h = await loadCompactIndexProgressive((loaded) => {
        setLoadedJobsCount(loaded);
      });
      setCompactIndex(h);
      setLoadedJobsCount(h.n);
      return h;
    } finally {
      setLoadingIndex(false);
    }
  }, [compactIndex]);

  useEffect(() => {
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    const trigger = () => {
      void ensureCompactIndex();
    };
    if (typeof win.requestIdleCallback === "function") {
      win.requestIdleCallback(trigger, { timeout: 120 });
    } else {
      const id = window.setTimeout(trigger, 60);
      return () => window.clearTimeout(id);
    }
  }, [ensureCompactIndex]);

  // Fetch honest community checks from D1 on mount
  useEffect(() => {
    fetch("/api/leaderboard")
      .then((r) => (r.ok ? (r.json() as Promise<{ community?: CommunitySummary }>) : null))
      .then((data) => {
        if (data?.community) setCommunity(data.community);
      })
      .catch(() => {});
  }, []);

  const recordCheck = useCallback((res: RoleAnalysisResult, rawQ: string) => {
    fetch("/api/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: rawQ,
        normalizedRole: res.normalizedRole,
        verdict: res.verdict,
        openRoles: res.openRoles,
      }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ community?: CommunitySummary }>) : null))
      .then((d) => {
        if (d?.community) setCommunity(d.community);
      })
      .catch(() => {});
  }, []);

  const resetToGlobalMode = useCallback(() => {
    setActiveQuery("");
    setQueryInput("");
    setAnalysis(globalAnalysis);
    setAcOpen(false);
    setActiveTab("radar");
    setInlinePage(1);
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("q");
      window.history.replaceState({}, "", nextUrl.toString());
    } catch {}
  }, [globalAnalysis]);

  const runSearch = useCallback(
    async (raw: string, logToCommunity = true) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        resetToGlobalMode();
        return;
      }
      setActiveQuery(trimmed);
      setQueryInput(trimmed);
      setAcOpen(false);
      setActiveTab("radar");
      setInlinePage(1);

      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("q", trimmed);
        window.history.replaceState({}, "", nextUrl.toString());
      } catch {}

      const preset = lookupPreset(trimmed);
      if (preset && (!compactIndex || !compactIndex.fullyLoaded)) {
        setAnalysis(preset);
        if (logToCommunity) recordCheck(preset, trimmed);
        return;
      }

      const h = await ensureCompactIndex();
      const computed = resolveAndAnalyzeCompact(trimmed, h);
      setAnalysis(computed);
      if (logToCommunity) recordCheck(computed, trimmed);
    },
    [compactIndex, ensureCompactIndex, lookupPreset, recordCheck, resetToGlobalMode],
  );

  // Sync URL ?q=... on initial load only if explicitly present
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q && q.trim().length > 0) {
      void runSearch(q, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+K, "/", and Esc to reset to Global Mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("radar");
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setAcOpen(true);
      } else if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setAcOpen(true);
      } else if (e.key === "Escape" && !selectedJob) {
        if (acOpen) {
          setAcOpen(false);
        } else if (activeQuery !== "") {
          resetToGlobalMode();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [acOpen, activeQuery, resetToGlobalMode, selectedJob]);

  // Autocomplete items
  const acItems = useMemo(
    () =>
      getAutocompleteSuggestions(
        queryInput,
        compactIndex,
        initialLeaderboard,
        allBoards,
      ),
    [queryInput, compactIndex, initialLeaderboard, allBoards],
  );

  const handleSelectAutocomplete = (item: AutocompleteItem) => {
    setAcOpen(false);
    if (item.kind === "LIVE_JOB" && item.jobIdx !== undefined && compactIndex) {
      const job = materializeJob(compactIndex, item.jobIdx);
      setSelectedJob({ ...job, jobIdx: item.jobIdx });
      return;
    }
    void runSearch(item.query, true);
  };

  // Inline Homepage Live Feed computed result
  const inlineFeedResult = useMemo(() => {
    const pageSize = 25;
    if (compactIndex && compactIndex.fullyLoaded) {
      const filters: ExplorerFilters = {
        ...DEFAULT_EXPLORER_FILTERS,
        q: inlineQ,
        ats: inlineAts,
        aiMode: inlineAiOnly ? "AI_ONLY" : "ALL",
        remoteOnly: inlineRemoteOnly,
        freshness: inlineFresh7d ? "7d" : "ALL",
        seniority: inlineSeniority,
        page: inlinePage,
        pageSize,
        diversifyPage1:
          !inlineQ &&
          inlineAts === "ALL" &&
          !inlineAiOnly &&
          !inlineRemoteOnly &&
          !inlineFresh7d &&
          inlineSeniority === "ALL" &&
          !analysis.companyKey,
      };
      if (!isGlobalMode) {
        if (analysis.roleId) filters.roleId = analysis.roleId;
        else if (analysis.companyKey) filters.companyKey = analysis.companyKey;
        else if (analysis.aiTermFilter) filters.aiTerm = analysis.aiTermFilter;
        else if (analysis.skillFilter) filters.skill = analysis.skillFilter;
        else if (analysis.locationFilter) {
          if (analysis.locationFilter.toLowerCase() === "remote") {
            filters.remoteOnly = true;
          } else {
            filters.locationQuery = analysis.locationFilter;
          }
        } else if (analysis.query) {
          filters.q = inlineQ ? `${analysis.query} ${inlineQ}` : analysis.query;
        }
      }
      return queryExplorerJobs(compactIndex, filters);
    }

    // Zero-stall instant fallback from initial-state.json while shards stream (<1s)
    const source = isGlobalMode ? initialLiveFeed : analysis.sampleJobs;
    const ql = inlineQ.trim().toLowerCase();
    const filtered = source.filter((j) => {
      if (inlineAts !== "ALL" && j.ats !== inlineAts) return false;
      if (inlineAiOnly && !j.aiRequired) return false;
      if (inlineRemoteOnly && !/\bremote\b/i.test(`${j.location} ${j.title}`)) return false;
      if (
        inlineSeniority === "senior_plus" &&
        j.seniority !== "senior" &&
        j.seniority !== "staff_lead" &&
        j.seniority !== "exec"
      ) {
        return false;
      }
      if (inlineSeniority === "junior" && j.seniority !== "junior") return false;
      if (
        ql &&
        !j.title.toLowerCase().includes(ql) &&
        !j.company.toLowerCase().includes(ql) &&
        !j.location.toLowerCase().includes(ql)
      ) {
        return false;
      }
      return true;
    });

    const total =
      isGlobalMode &&
      !ql &&
      inlineAts === "ALL" &&
      !inlineAiOnly &&
      !inlineRemoteOnly &&
      !inlineFresh7d &&
      inlineSeniority === "ALL"
        ? meta.totalJobs
        : filtered.length;
    const start = (inlinePage - 1) * pageSize;
    return {
      total,
      pageJobs: filtered.slice(start, start + pageSize),
    };
  }, [
    compactIndex,
    inlineQ,
    inlineAts,
    inlineAiOnly,
    inlineRemoteOnly,
    inlineFresh7d,
    inlineSeniority,
    inlinePage,
    isGlobalMode,
    analysis,
    initialLiveFeed,
    meta.totalJobs,
  ]);

  const inlineHasFilters =
    Boolean(inlineQ) ||
    inlineAts !== "ALL" ||
    inlineAiOnly ||
    inlineRemoteOnly ||
    inlineFresh7d ||
    inlineSeniority !== "ALL";

  const resetInlineFilters = () => {
    setInlineQ("");
    setInlineAts("ALL");
    setInlineAiOnly(false);
    setInlineRemoteOnly(false);
    setInlineFresh7d(false);
    setInlineSeniority("ALL");
    setInlinePage(1);
  };

  const scrollToInlineFeed = () => {
    inlineFeedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openExplorerWith = useCallback(
    (patch: Partial<ExplorerFilters>) => {
      void ensureCompactIndex();
      setExplorerFilters({
        ...DEFAULT_EXPLORER_FILTERS,
        ...patch,
        page: 1,
      });
      setActiveTab("explorer");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [ensureCompactIndex],
  );

  const explorerPatchForCurrentAnalysis = useCallback((): Partial<ExplorerFilters> => {
    if (isGlobalMode) return {};
    if (analysis.companyKey) return { companyKey: analysis.companyKey };
    if (analysis.roleId) return { roleId: analysis.roleId };
    if (analysis.aiTermFilter) return { aiTerm: analysis.aiTermFilter };
    if (analysis.skillFilter) return { skill: analysis.skillFilter };
    if (analysis.locationFilter) {
      if (analysis.locationFilter.toLowerCase() === "remote") {
        return { remoteOnly: true };
      }
      return { locationQuery: analysis.locationFilter };
    }
    if (analysis.query) return { q: analysis.query };
    return {};
  }, [analysis, isGlobalMode]);

  const handlePingConsoleBoard = async () => {
    if (!analysis.companyAts || !analysis.companyToken || !analysis.companyKey) return;
    setPingingConsoleBoard(true);
    try {
      const atsId = analysis.companyAts.toLowerCase();
      const qs = new URLSearchParams({ ats: atsId, token: analysis.companyToken });
      const res = await fetch(`/api/verify-board?${qs.toString()}`);
      const data = (await res.json()) as LiveBoardProof;
      if (res.ok) {
        setBoardProofCache((prev) => ({ ...prev, [analysis.companyKey!]: data }));
      }
    } finally {
      setPingingConsoleBoard(false);
    }
  };

  const handleDownloadReceipt = async () => {
    setExportingPng(true);
    try {
      const blob = await renderReceiptPng(analysis, {
        totalBoards: meta.totalBoards,
        totalJobs: meta.totalJobs,
        fetchedAtEt: meta.fetchedAtEt,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = analysis.normalizedRole
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      a.download = `jobgtm-${slug || "global-index"}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      setExportingPng(false);
    }
  };

  const handleShareX = () => {
    const shareText = isGlobalMode
      ? `${meta.totalJobs.toLocaleString("en-US")} verified live jobs across ${meta.totalBoards.toLocaleString("en-US")} direct-employer boards on 6 official ATS APIs: ${meta.globalAiPct}% cite AI/LLM.\n\nInspect and live-verify any posting:`
      : `${analysis.normalizedRole}: ${analysis.verdictLabel} (${analysis.openRoles.toLocaleString("en-US")} live roles across ${analysis.companiesHiring.toLocaleString("en-US")}/${meta.totalBoards.toLocaleString("en-US")} boards, ${analysis.aiRequiredPct}% cite AI, ${analysis.seniorPlusPct}% Senior+).\n\nLive-verify any job across 6 ATS APIs:`;
    const shareUrl = `https://jobgtm.motionviz.workers.dev/${
      isGlobalMode ? "" : `?q=${encodeURIComponent(analysis.normalizedRole)}`
    }`;
    const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
    window.open(intent, "_blank", "noopener,noreferrer");
  };

  const activeColor = verdictColor(analysis.verdict);
  const activeBoardProof = analysis.companyKey
    ? boardProofCache[analysis.companyKey]
    : undefined;

  const globalSeniorPct =
    meta.globalSeniorPct ??
    Math.round((meta.globalSeniorCount / Math.max(1, meta.totalJobs)) * 1000) / 10;
  const globalJuniorPct =
    meta.globalJuniorPct ??
    Math.round((meta.globalJuniorCount / Math.max(1, meta.totalJobs)) * 1000) / 10;

  const inlineTotalPages = Math.max(1, Math.ceil(inlineFeedResult.total / 25));
  const inlineSafePage = Math.min(inlinePage, inlineTotalPages);
  const inlineStartRow =
    inlineFeedResult.total === 0 ? 0 : (inlineSafePage - 1) * 25 + 1;
  const inlineEndRow = Math.min(inlineFeedResult.total, inlineSafePage * 25);

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#07080A] text-[#F4F4F0]">
      {/* Sticky 54px Precision Obsidian Header */}
      <header className="sticky top-0 z-40 border-b border-[rgba(255,255,255,0.09)] bg-[#07080A]">
        <div className="mx-auto flex h-[54px] max-w-[1340px] items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left Wordmark (100% unclipped at 320px & 390px) */}
          <button
            type="button"
            onClick={resetToGlobalMode}
            className="flex shrink-0 items-center gap-2 text-left"
          >
            <span className="h-2.5 w-2.5 shrink-0 bg-[#22C55E]" />
            <span className="font-display text-[14px] font-bold tracking-[0.04em] text-[#F4F4F0]">
              JOBGTM
            </span>
            <span className="hidden font-mono-tech text-[10.5px] uppercase tracking-[0.06em] text-[#9A9EA6] sm:inline">
              / HIRING OR COOKED
            </span>
          </button>

          {/* Center 4-Mode Switcher (desktop) */}
          <nav
            aria-label="Workspace modes"
            className="hidden items-center gap-1 md:flex"
          >
            {(
              [
                ["radar", "01 RADAR"],
                ["explorer", "02 EXPLORER"],
                ["boards", "03 BOARDS"],
                ["compare", "04 COMPARE"],
              ] as Array<[WorkspaceTab, string]>
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  if (tab === "explorer") void ensureCompactIndex();
                  setActiveTab(tab);
                }}
                className={`h-8 border px-3 font-mono-tech text-[11px] uppercase tracking-[0.06em] transition ${
                  activeTab === tab
                    ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                    : "border-transparent text-[#9A9EA6] hover:border-[rgba(255,255,255,0.16)] hover:text-[#F4F4F0]"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right Command K + Live Telemetry Pill */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("radar");
                setTimeout(() => {
                  searchInputRef.current?.focus();
                  setAcOpen(true);
                }, 20);
              }}
              className="flex h-8 items-center gap-1.5 border border-[rgba(255,255,255,0.16)] bg-[#0D0F13] px-2 font-mono-tech text-[11px] text-[#9A9EA6] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
              title="Universal Search (Cmd+K or /)"
            >
              <Command className="h-3 w-3" />
              <span className="hidden sm:inline">K</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("boards")}
              className="flex h-8 items-center gap-1.5 border border-[rgba(34,197,94,0.32)] bg-[rgba(34,197,94,0.08)] px-2 font-mono-tech text-[10px] uppercase tracking-[0.04em] text-[#22C55E] hover:border-[#22C55E] sm:px-2.5 sm:text-[10.5px]"
              title={`6 ATS · ${meta.totalBoards.toLocaleString("en-US")} verified boards · ${meta.totalJobs.toLocaleString("en-US")} live jobs · Synced ${meta.fetchedAtEt}`}
            >
              <span className="pulse-dot h-1.5 w-1.5 shrink-0 rounded-full bg-[#22C55E]" />
              <span className="hidden lg:inline">
                6 ATS · {meta.totalBoards.toLocaleString("en-US")} BOARDS ·{" "}
                {meta.totalJobs.toLocaleString("en-US")} LIVE JOBS · ET
              </span>
              <span className="lg:hidden">
                {meta.totalBoards.toLocaleString("en-US")} BOARDS ·{" "}
                {formatCompactJobs(meta.totalJobs)} LIVE
              </span>
            </button>
          </div>
        </div>

        {/* Mobile 4-Mode Strip (fits cleanly down to 320px with zero clipping) */}
        <div className="grid grid-cols-4 gap-1 border-t border-[rgba(255,255,255,0.07)] px-2 py-1.5 md:hidden">
          {(
            [
              ["radar", "01 RADAR"],
              ["explorer", "02 EXPLORER"],
              ["boards", "03 BOARDS"],
              ["compare", "04 COMPARE"],
            ] as Array<[WorkspaceTab, string]>
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                if (tab === "explorer") void ensureCompactIndex();
                setActiveTab(tab);
              }}
              className={`truncate border px-1 py-1.5 text-center font-mono-tech text-[9px] uppercase tracking-[0.02em] sm:text-[10.5px] sm:tracking-[0.05em] ${
                activeTab === tab
                  ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                  : "border-[rgba(255,255,255,0.1)] bg-[#0D0F13] text-[#9A9EA6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-[1340px] space-y-6 px-3 py-5 sm:px-5 sm:py-6">
        {/* Universal Command Search Bar (Empty by default — Global-First) */}
        {activeTab === "radar" && (
          <section className="space-y-3">
            <div className="relative">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(queryInput, true);
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9EA6]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={queryInput}
                    onFocus={() => setAcOpen(true)}
                    onBlur={() => setTimeout(() => setAcOpen(false), 160)}
                    onChange={(e) => {
                      setQueryInput(e.target.value);
                      setAcOpen(true);
                      setAcCursor(-1);
                    }}
                    onKeyDown={(e) => {
                      if (!acOpen || acItems.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setAcCursor((c) => (c + 1) % acItems.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setAcCursor((c) =>
                          c <= 0 ? acItems.length - 1 : c - 1,
                        );
                      } else if (e.key === "Enter" && acCursor >= 0 && acItems[acCursor]) {
                        e.preventDefault();
                        handleSelectAutocomplete(acItems[acCursor]);
                      } else if (e.key === "Escape") {
                        setAcOpen(false);
                      }
                    }}
                    placeholder={`Search ${meta.totalJobs.toLocaleString("en-US")}+ live jobs by role, company, skill, or city...`}
                    className="h-[52px] w-full border border-[rgba(255,255,255,0.16)] bg-[#0D0F13] pl-10 pr-16 text-[15px] text-[#F4F4F0] placeholder-[#5C616B] transition focus:border-[#F4F4F0] focus:outline-none"
                    aria-label="Universal job, company, skill, and location search"
                  />
                  {queryInput ? (
                    <button
                      type="button"
                      onClick={resetToGlobalMode}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9A9EA6] hover:text-[#F4F4F0]"
                      aria-label="Reset to all live jobs"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <span className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 font-mono-tech text-[11px] text-[#5C616B] sm:inline">
                      ⌘K
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  className="flex h-[52px] shrink-0 items-center justify-center gap-2 bg-[#F4F4F0] px-6 font-mono-tech text-[12px] font-semibold uppercase tracking-[0.06em] text-[#07080A] transition hover:bg-white"
                >
                  Inspect Live
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              {/* Grouped Instant Autocomplete Popover */}
              {acOpen && acItems.length > 0 && (
                <div
                  className="absolute left-0 right-0 top-[56px] z-30 border border-[rgba(255,255,255,0.22)] bg-[#0D0F13] shadow-2xl"
                  role="listbox"
                  aria-label="Search suggestions"
                >
                  <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.08)] bg-[#090B0E] px-3.5 py-2 font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
                    <span>
                      INSTANT ENTITY RESOLVER · {meta.totalBoards.toLocaleString("en-US")} BOARDS ·{" "}
                      {meta.totalJobs.toLocaleString("en-US")} JOBS
                    </span>
                    <span>↑↓ NAVIGATE · ENTER SELECT</span>
                  </div>
                  <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                    {acItems.map((item, idx) => (
                      <button
                        key={`${item.kind}-${item.label}-${idx}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectAutocomplete(item);
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                          idx === acCursor ? "bg-[#14171D]" : "hover:bg-[#14171D]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`shrink-0 border px-1.5 py-0.5 font-mono-tech text-[9.5px] font-semibold uppercase ${
                              item.kind === "COMPANY"
                                ? "border-[rgba(34,197,94,0.4)] bg-[rgba(34,197,94,0.1)] text-[#22C55E]"
                                : item.kind === "SKILL"
                                  ? "border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.1)] text-[#F59E0B]"
                                  : item.kind === "LIVE_JOB"
                                    ? "border-[rgba(56,189,248,0.4)] bg-[rgba(56,189,248,0.1)] text-[#38BDF8]"
                                    : "border-[rgba(255,255,255,0.18)] bg-[#090B0E] text-[#D4D6DC]"
                            }`}
                          >
                            {item.kind === "LIVE_JOB" ? "LIVE JOB" : item.kind}
                          </span>
                          <span className="truncate text-[14px] font-medium text-[#F4F4F0]">
                            {item.label}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono-tech text-[11px] text-[#9A9EA6]">
                          {item.meta}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Global-First Chip Rail: Chip #1 = ALL LIVE JOBS (193,102) */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
              <button
                type="button"
                onClick={resetToGlobalMode}
                className={`flex shrink-0 items-center gap-1.5 border px-3 py-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] transition ${
                  isGlobalMode
                    ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A]"
                    : "border-[rgba(255,255,255,0.18)] bg-[#0D0F13] text-[#F4F4F0] hover:border-[#F4F4F0]"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                ALL LIVE JOBS ({meta.totalJobs.toLocaleString("en-US")})
              </button>

              {ROLE_CHIPS.map((chip) => {
                const lb = lookupPreset(chip.query);
                const isActive =
                  !isGlobalMode &&
                  (analysis.normalizedRole.toLowerCase() === chip.query.toLowerCase() ||
                    analysis.query.toLowerCase() === chip.label.toLowerCase());
                const dotColor = lb ? verdictColor(lb.verdict) : "#9A9EA6";
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void runSearch(chip.query, true)}
                    className={`flex shrink-0 items-center gap-1.5 border px-2.5 py-1.5 font-mono-tech text-[11px] transition ${
                      isActive
                        ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                        : "border-[rgba(255,255,255,0.1)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: dotColor }}
                    />
                    <span>{chip.label}</span>
                    {lb && (
                      <span
                        className={
                          isActive ? "text-[#07080A]/70" : "text-[#5C616B]"
                        }
                      >
                        {lb.openRoles.toLocaleString("en-US")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 01: GLOBAL RADAR + VERDICT CONSOLE + INLINE LIVE JOB FEED */}
        {activeTab === "radar" && (
          <>
            {/* Asymmetric 5fr / 7fr Above-the-Fold Hero Split */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left 5 cols: Global Live Market Index OR Active Entity Verdict Console */}
              <div className="reticle-panel flex flex-col justify-between p-5 lg:col-span-5">
                {isGlobalMode ? (
                  /* GLOBAL LIVE MARKET INDEX (Default Boot State) */
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-tech text-[10.5px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                        GLOBAL LIVE MARKET INDEX · {meta.fetchedAtEt}
                      </span>
                      <span className="border border-[rgba(34,197,94,0.4)] bg-[rgba(34,197,94,0.1)] px-2 py-0.5 font-mono-tech text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#22C55E]">
                        DIRECT EMPLOYER APIS ONLY
                      </span>
                    </div>

                    {/* Six-Figure Hero Scale Numeral */}
                    <div className="mt-4">
                      <div
                        className="font-display font-bold leading-[0.95] tracking-[-0.045em] text-[#F4F4F0] tabular-nums"
                        style={{ fontSize: "clamp(42px, 4.8vw, 64px)" }}
                      >
                        {meta.totalJobs.toLocaleString("en-US")}
                      </div>
                      <div className="mt-2 font-mono-tech text-[11px] uppercase tracking-[0.06em] text-[#9A9EA6]">
                        VERIFIED LIVE OPEN ROLES ACROSS{" "}
                        <span className="text-[#F4F4F0]">
                          {meta.totalBoards.toLocaleString("en-US")} DIRECT EMPLOYERS
                        </span>
                      </div>
                    </div>

                    {/* 6 Clickable ATS Platform Pills */}
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {meta.sources.map((src) => {
                        const isAtsSelected = inlineAts === src.label;
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() => {
                              setInlineAts(isAtsSelected ? "ALL" : src.label);
                              setInlinePage(1);
                              scrollToInlineFeed();
                            }}
                            className={`border px-2 py-1 font-mono-tech text-[10.5px] transition ${
                              isAtsSelected
                                ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                                : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#D4D6DC] hover:border-[#F4F4F0]"
                            }`}
                          >
                            {src.label} · {src.jobs.toLocaleString("en-US")}
                          </button>
                        );
                      })}
                    </div>

                    {/* Compact Global Reality Strip */}
                    <div className="mt-4 space-y-3 border-t border-[rgba(255,255,255,0.09)] pt-4">
                      <div>
                        <div className="flex items-center justify-between font-mono-tech text-[10.5px]">
                          <span className="uppercase tracking-[0.06em] text-[#9A9EA6]">
                            GLOBAL AI / LLM MENTION
                          </span>
                          <span className="font-semibold text-[#F59E0B]">
                            {meta.globalAiPct.toFixed(1)}% (
                            {meta.globalAiCount.toLocaleString("en-US")})
                          </span>
                        </div>
                        <div className="mt-1.5 h-[3px] w-full bg-[rgba(255,255,255,0.08)]">
                          <div
                            className="h-full bg-[#F59E0B]"
                            style={{ width: `${Math.min(100, meta.globalAiPct)}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between font-mono-tech text-[10.5px]">
                          <span className="uppercase tracking-[0.06em] text-[#9A9EA6]">
                            SENIOR+ VS JUNIOR CLIFF
                          </span>
                          <span>
                            <span className="font-semibold text-[#FF4D2E]">
                              {globalSeniorPct.toFixed(1)}% Senior+
                            </span>{" "}
                            <span className="text-[#5C616B]">vs</span>{" "}
                            <span className="text-[#D4D6DC]">
                              {globalJuniorPct.toFixed(1)}% Junior
                            </span>
                          </span>
                        </div>
                        <div className="mt-1.5 flex h-[3px] w-full overflow-hidden bg-[rgba(255,255,255,0.08)]">
                          <div
                            className="h-full bg-[#FF4D2E]"
                            style={{ width: `${Math.min(100, globalSeniorPct)}%` }}
                          />
                          <div
                            className="h-full bg-[#38BDF8]"
                            style={{ width: `${Math.min(100, globalJuniorPct)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Primary CTA Row */}
                    <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => {
                          resetInlineFilters();
                          scrollToInlineFeed();
                        }}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap bg-[#F4F4F0] px-3 py-2.5 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] text-[#07080A] transition hover:bg-white sm:px-4 sm:text-[11.5px]"
                      >
                        Explore All {meta.totalJobs.toLocaleString("en-US")} Live Jobs
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("compare")}
                        className="min-h-[44px] shrink-0 border border-[rgba(255,255,255,0.22)] bg-[#14171D] px-4 py-2.5 font-mono-tech text-[11px] font-medium uppercase tracking-[0.05em] text-[#F4F4F0] hover:border-[#F4F4F0]"
                      >
                        Compare Roles
                      </button>
                    </div>
                  </div>
                ) : (
                  /* ACTIVE ENTITY / ROLE VERDICT CONSOLE */
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={resetToGlobalMode}
                        className="inline-flex items-center gap-1.5 border border-[rgba(255,255,255,0.22)] bg-[#14171D] px-2.5 py-1 font-mono-tech text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#F4F4F0] transition hover:border-[#F4F4F0]"
                      >
                        <ArrowLeft className="h-3 w-3" />
                        ALL {meta.totalJobs.toLocaleString("en-US")} LIVE JOBS
                      </button>
                      <span
                        className="border px-2 py-0.5 font-mono-tech text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                        style={{
                          color: activeColor,
                          borderColor: `${activeColor}66`,
                          backgroundColor: `${activeColor}18`,
                        }}
                      >
                        {analysis.verdictLabel}
                      </span>
                    </div>

                    <h1 className="mt-3 font-display text-[32px] font-bold leading-[1.02] tracking-[-0.035em] text-[#F4F4F0] sm:text-[40px]">
                      {analysis.normalizedRole}
                    </h1>

                    <p className="mt-2.5 text-[14px] leading-relaxed text-[#B8BCC4]">
                      {analysis.verdictSummary}
                    </p>

                    {/* Calibrated Demand Index Meter */}
                    {analysis.verdict !== "NO_MATCH" && (
                      <div className="mt-4 border border-[rgba(255,255,255,0.09)] bg-[#090B0E] p-3.5">
                        <div className="flex items-end justify-between">
                          <span className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                            {analysis.entityKind === "company"
                              ? "OFFICIAL BOARD VOLUME"
                              : "CALIBRATED DEMAND INDEX"}
                          </span>
                          <span
                            className="font-mono-tech text-[22px] font-semibold leading-none"
                            style={{ color: activeColor }}
                          >
                            {analysis.entityKind === "company"
                              ? analysis.openRoles.toLocaleString("en-US")
                              : `${analysis.demandScore}/100`}
                          </span>
                        </div>
                        <div className="mt-2.5 h-1.5 w-full bg-[rgba(255,255,255,0.08)]">
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: `${
                                analysis.entityKind === "company"
                                  ? Math.min(100, Math.max(8, (analysis.openRoles / 3631) * 100))
                                  : analysis.demandScore
                              }%`,
                              backgroundColor: activeColor,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Zero-Match Honest Empty State Suggestions */}
                    {analysis.verdict === "NO_MATCH" && (
                      <div className="mt-4 border border-[rgba(255,255,255,0.12)] bg-[#090B0E] p-3.5">
                        <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                          TRY ONE OF THESE VERIFIED QUERIES
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {SUGGESTED_FALLBACKS.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => void runSearch(s, true)}
                              className="border border-[rgba(255,255,255,0.18)] bg-[#14171D] px-2.5 py-1 font-mono-tech text-[11px] text-[#F4F4F0] hover:border-[#F4F4F0]"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Company Board Live Ping Action */}
                    {analysis.entityKind === "company" && analysis.companyToken && (
                      <div className="mt-4 flex flex-wrap items-center gap-2 border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.06)] p-3">
                        <button
                          type="button"
                          onClick={() => void handlePingConsoleBoard()}
                          disabled={pingingConsoleBoard}
                          className="inline-flex h-8 items-center gap-1.5 bg-[#22C55E] px-3 font-mono-tech text-[11px] font-semibold uppercase text-[#07080A] hover:bg-[#34d36e] disabled:opacity-50"
                        >
                          {pingingConsoleBoard ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Radio className="h-3.5 w-3.5" />
                          )}
                          Ping Live {analysis.companyAts} API
                        </button>
                        {activeBoardProof && activeBoardProof.live && (
                          <span className="font-mono-tech text-[11px] text-[#22C55E]">
                            HTTP {activeBoardProof.httpStatus} · {activeBoardProof.latencyMs}ms ·{" "}
                            {activeBoardProof.liveJobCount?.toLocaleString("en-US")} LIVE
                          </span>
                        )}
                      </div>
                    )}

                    {/* Action Row */}
                    <div className="mt-5 space-y-2">
                      {analysis.openRoles > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openExplorerWith(explorerPatchForCurrentAnalysis())
                          }
                          className="flex h-11 w-full items-center justify-center gap-2 bg-[#F4F4F0] px-4 font-mono-tech text-[12px] font-semibold uppercase tracking-[0.06em] text-[#07080A] transition hover:bg-white"
                        >
                          Explore All {analysis.openRoles.toLocaleString("en-US")} Live Jobs
                          <ArrowUpRight className="h-4 w-4" />
                        </button>
                      )}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (analysis.roleId) setCompareB(analysis.normalizedRole);
                            setActiveTab("compare");
                          }}
                          className="h-9 border border-[rgba(255,255,255,0.16)] bg-[#14171D] font-mono-tech text-[10.5px] uppercase text-[#D4D6DC] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                        >
                          Compare
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadReceipt()}
                          disabled={exportingPng}
                          className="flex h-9 items-center justify-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] font-mono-tech text-[10.5px] uppercase text-[#D4D6DC] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                        >
                          <Download className="h-3 w-3" />
                          PNG
                        </button>
                        <button
                          type="button"
                          onClick={handleShareX}
                          className="flex h-9 items-center justify-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] font-mono-tech text-[10.5px] uppercase text-[#D4D6DC] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                        >
                          <Share2 className="h-3 w-3" />
                          Share X
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Right 7 cols: Interactive 2D Market Reality Radar */}
              <div className="lg:col-span-7">
                <MarketRadar
                  leaderboard={initialLeaderboard}
                  activeRoleLabel={analysis.normalizedRole}
                  isGlobalMode={isGlobalMode}
                  onSelectRole={(roleLabel) => void runSearch(roleLabel, true)}
                />
              </div>
            </section>

            {/* 4 Clickable Global / Entity KPI Tiles (Directly Below Hero) */}
            <section
              aria-label="Interactive KPI filters"
              className="grid grid-cols-2 gap-3 lg:grid-cols-4"
            >
              <button
                type="button"
                onClick={() => {
                  resetInlineFilters();
                  scrollToInlineFeed();
                }}
                className="reticle-panel group p-4 text-left transition hover:border-[rgba(255,255,255,0.28)] hover:bg-[#14171D]"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>01 LIVE VERIFIED JOBS</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#5C616B] group-hover:text-[#F4F4F0]" />
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none text-[#F4F4F0] sm:text-[34px]">
                  {analysis.openRoles.toLocaleString("en-US")}
                </div>
                <div className="mt-1.5 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.companiesHiring.toLocaleString("en-US")}{" "}
                  {analysis.companiesHiring === 1 ? "employer" : "employers"} · 0 aggregators
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInlineAiOnly((v) => !v);
                  setInlinePage(1);
                  scrollToInlineFeed();
                }}
                className={`reticle-panel group p-4 text-left transition hover:border-[#F59E0B] hover:bg-[#14171D] ${
                  inlineAiOnly ? "border-[#F59E0B]" : ""
                }`}
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>02 AI / LLM MENTION RATE</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#5C616B] group-hover:text-[#F59E0B]" />
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none text-[#F59E0B] sm:text-[34px]">
                  {analysis.aiRequiredPct.toFixed(1)}%
                </div>
                <div className="mt-1.5 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.aiRequiredCount.toLocaleString("en-US")} live posts cite AI / LLM
                </div>
              </button>

              <div className="reticle-panel p-4 text-left">
                <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  03 SENIOR+ VS JUNIOR
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none text-[#F4F4F0] sm:text-[34px]">
                  {analysis.seniorPlusPct.toFixed(1)}%
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono-tech text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setInlineSeniority((s) =>
                        s === "senior_plus" ? "ALL" : "senior_plus",
                      );
                      setInlinePage(1);
                      scrollToInlineFeed();
                    }}
                    className={`border px-1.5 py-0.5 ${
                      inlineSeniority === "senior_plus"
                        ? "border-[#FF4D2E] bg-[rgba(255,77,46,0.16)] text-[#FF4D2E]"
                        : "border-[rgba(255,255,255,0.16)] bg-[#090B0E] text-[#D4D6DC] hover:border-[#F4F4F0]"
                    }`}
                  >
                    Senior+ ({analysis.seniorPlusCount.toLocaleString("en-US")})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineSeniority((s) => (s === "junior" ? "ALL" : "junior"));
                      setInlinePage(1);
                      scrollToInlineFeed();
                    }}
                    className={`border px-1.5 py-0.5 ${
                      inlineSeniority === "junior"
                        ? "border-[#38BDF8] bg-[rgba(56,189,248,0.16)] text-[#38BDF8]"
                        : "border-[rgba(56,189,248,0.3)] bg-[rgba(56,189,248,0.08)] text-[#38BDF8] hover:border-[#38BDF8]"
                    }`}
                  >
                    Junior ({analysis.juniorEntryCount.toLocaleString("en-US")})
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setInlineFresh7d((v) => !v);
                  setInlinePage(1);
                  scrollToInlineFeed();
                }}
                className={`reticle-panel group p-4 text-left transition hover:border-[#22C55E] hover:bg-[#14171D] ${
                  inlineFresh7d ? "border-[#22C55E]" : ""
                }`}
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>04 7-DAY FRESHNESS</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#5C616B] group-hover:text-[#22C55E]" />
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none text-[#22C55E] sm:text-[34px]">
                  {analysis.fresh7dPct.toFixed(1)}%
                </div>
                <div className="mt-1.5 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.fresh7dCount.toLocaleString("en-US")} updated in last 7d
                </div>
              </button>
            </section>

            {/* INLINE LIVE VERIFIABLE JOB FEED RIGHT ON THE HOMEPAGE */}
            <section ref={inlineFeedRef} className="reticle-panel overflow-hidden">
              {/* Feed Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.09)] px-4 py-3.5 sm:px-5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono-tech text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9A9EA6]">
                    LIVE VERIFIABLE JOB FEED
                    {!isGlobalMode ? ` · ${analysis.normalizedRole.toUpperCase()}` : ""}
                  </span>
                  <span className="border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-2 py-0.5 font-mono-tech text-[11px] text-[#F4F4F0] tabular-nums">
                    Showing {inlineStartRow.toLocaleString("en-US")}-
                    {inlineEndRow.toLocaleString("en-US")} of{" "}
                    {inlineFeedResult.total.toLocaleString("en-US")}
                  </span>
                  {loadingIndex && loadedJobsCount < meta.totalJobs && (
                    <span className="inline-flex items-center gap-1 font-mono-tech text-[10.5px] text-[#22C55E]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Hydrating {loadedJobsCount.toLocaleString("en-US")}/
                      {meta.totalJobs.toLocaleString("en-US")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openExplorerWith(explorerPatchForCurrentAnalysis())}
                  className="font-mono-tech text-[11px] uppercase tracking-[0.04em] text-[#F4F4F0] hover:underline"
                >
                  Open Full Explorer (All Filters) ↗
                </button>
              </div>

              {/* Inline Quick-Filter Toolbar */}
              <div className="flex flex-col gap-2.5 border-b border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full lg:max-w-[320px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C616B]" />
                  <input
                    type="text"
                    value={inlineQ}
                    onChange={(e) => {
                      setInlineQ(e.target.value);
                      setInlinePage(1);
                    }}
                    placeholder="Filter feed by title, company, or city..."
                    className="h-9 w-full border border-[rgba(255,255,255,0.14)] bg-[#0D0F13] pl-8 pr-7 text-[13px] text-[#F4F4F0] placeholder-[#5C616B] focus:border-[#F4F4F0] focus:outline-none"
                  />
                  {inlineQ && (
                    <button
                      type="button"
                      onClick={() => {
                        setInlineQ("");
                        setInlinePage(1);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9A9EA6] hover:text-[#F4F4F0]"
                      aria-label="Clear feed filter"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10.5px]">
                  {(
                    [
                      "ALL",
                      "Greenhouse",
                      "Ashby",
                      "Recruitee",
                      "Lever",
                      "Pinpoint",
                      "SmartRecruiters",
                    ] as Array<"ALL" | AtsPlatform>
                  ).map((ats) => (
                    <button
                      key={ats}
                      type="button"
                      onClick={() => {
                        setInlineAts(ats);
                        setInlinePage(1);
                      }}
                      className={`min-h-[30px] border px-2 uppercase transition ${
                        inlineAts === ats
                          ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                          : "border-[rgba(255,255,255,0.12)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
                      }`}
                    >
                      {ats === "ALL" ? "All 6 ATS" : ats}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      setInlineAiOnly((v) => !v);
                      setInlinePage(1);
                    }}
                    className={`min-h-[30px] border px-2 uppercase transition ${
                      inlineAiOnly
                        ? "border-[#F59E0B] bg-[rgba(245,158,11,0.16)] text-[#F59E0B] font-semibold"
                        : "border-[rgba(255,255,255,0.12)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[#F59E0B]"
                    }`}
                  >
                    AI Mention
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInlineRemoteOnly((v) => !v);
                      setInlinePage(1);
                    }}
                    className={`min-h-[30px] border px-2 uppercase transition ${
                      inlineRemoteOnly
                        ? "border-[#38BDF8] bg-[rgba(56,189,248,0.16)] text-[#38BDF8] font-semibold"
                        : "border-[rgba(255,255,255,0.12)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[#38BDF8]"
                    }`}
                  >
                    Remote
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInlineFresh7d((v) => !v);
                      setInlinePage(1);
                    }}
                    className={`min-h-[30px] border px-2 uppercase transition ${
                      inlineFresh7d
                        ? "border-[#22C55E] bg-[rgba(34,197,94,0.16)] text-[#22C55E] font-semibold"
                        : "border-[rgba(255,255,255,0.12)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[#22C55E]"
                    }`}
                  >
                    7d Fresh
                  </button>

                  {inlineHasFilters && (
                    <button
                      type="button"
                      onClick={resetInlineFilters}
                      className="min-h-[30px] px-2 uppercase text-[#FF4D2E] underline hover:text-[#ff7860]"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Feed Rows */}
              {inlineFeedResult.pageJobs.length === 0 ? (
                <div className="p-10 text-center">
                  <div className="font-display text-[17px] font-semibold text-[#F4F4F0]">
                    0 live jobs match these inline filters
                  </div>
                  <button
                    type="button"
                    onClick={resetInlineFilters}
                    className="mt-3 border border-[rgba(255,255,255,0.2)] bg-[#14171D] px-4 py-2 font-mono-tech text-[11px] uppercase text-[#F4F4F0] hover:border-[#F4F4F0]"
                  >
                    Reset Inline Filters
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[rgba(255,255,255,0.07)]">
                  {inlineFeedResult.pageJobs.map((job) => (
                    <div
                      key={`inline-${job.ats}-${job.boardToken}-${job.id}`}
                      onClick={() => setSelectedJob(job)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedJob(job);
                        }
                      }}
                      className="grid cursor-pointer grid-cols-1 gap-2 px-4 py-3 transition hover:bg-[#14171D] sm:px-5 md:grid-cols-12 md:items-center md:gap-3"
                    >
                      {/* Col 1: Title + AI micro-pill */}
                      <div className="flex min-w-0 items-center gap-2 md:col-span-5">
                        <span className="truncate text-[14.5px] font-semibold text-[#F4F4F0]">
                          {job.title}
                        </span>
                        {job.aiRequired && (
                          <span className="shrink-0 border border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.12)] px-1.5 py-0.5 font-mono-tech text-[9.5px] font-semibold uppercase text-[#F59E0B]">
                            AI
                          </span>
                        )}
                      </div>

                      {/* Col 2: Employer + ATS micro-badge */}
                      <div className="flex min-w-0 items-center gap-2 md:col-span-3">
                        <span className="truncate text-[13.5px] font-medium text-[#D4D6DC]">
                          {job.company}
                        </span>
                        <span className="shrink-0 border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-1.5 py-0.5 font-mono-tech text-[9.5px] uppercase text-[#9A9EA6]">
                          {atsShortBadge(job.ats)}
                        </span>
                      </div>

                      {/* Col 3: Location & Freshness ET */}
                      <div className="truncate font-mono-tech text-[11.5px] text-[#9A9EA6] md:col-span-2">
                        {job.location} · {formatShortEt(job.updatedAt)} ET
                      </div>

                      {/* Col 4: Verify Live CTA */}
                      <div className="flex items-center md:col-span-2 md:justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedJob(job);
                          }}
                          className="flex h-9 w-full items-center justify-center gap-1.5 border border-[rgba(255,255,255,0.2)] bg-[#090B0E] px-3 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] text-[#F4F4F0] transition hover:border-[#22C55E] hover:text-[#22C55E] md:h-8 md:w-auto"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
                          Verify Live ↗
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Inline Pagination Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3 font-mono-tech text-[11.5px] text-[#9A9EA6] sm:px-5">
                <span>
                  Showing {inlineStartRow.toLocaleString("en-US")}-
                  {inlineEndRow.toLocaleString("en-US")} of{" "}
                  {inlineFeedResult.total.toLocaleString("en-US")} verified live jobs
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={inlineSafePage <= 1}
                    onClick={() => setInlinePage((p) => Math.max(1, p - 1))}
                    className="flex h-9 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-3 text-[#F4F4F0] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <span className="px-1 text-[#D4D6DC]">
                    Page {inlineSafePage.toLocaleString("en-US")} of{" "}
                    {inlineTotalPages.toLocaleString("en-US")}
                  </span>
                  <button
                    type="button"
                    disabled={inlineSafePage >= inlineTotalPages}
                    onClick={() => {
                      void ensureCompactIndex();
                      setInlinePage((p) => Math.min(inlineTotalPages, p + 1));
                    }}
                    className="flex h-9 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-3 text-[#F4F4F0] disabled:opacity-35"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </section>

            {/* Interactive Hiring Companies & Skill/AI Chips */}
            {analysis.openRoles > 0 && (
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Top Companies (or Top Departments in Company mode) */}
                <div className="reticle-panel p-5 lg:col-span-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                      {analysis.entityKind === "company"
                        ? "TOP HIRING DEPARTMENTS (CLICK TO FILTER)"
                        : "TOP HIRING EMPLOYERS (CLICK ANY BAR TO INSPECT)"}
                    </span>
                    <span className="font-mono-tech text-[10.5px] text-[#5C616B]">
                      {analysis.companiesHiring.toLocaleString("en-US")} BOARDS
                    </span>
                  </div>

                  {analysis.entityKind === "company" &&
                  analysis.topDepartments &&
                  analysis.topDepartments.length > 0 ? (
                    <div className="mt-4 space-y-2.5">
                      {analysis.topDepartments.map((dept) => (
                        <button
                          key={dept.name}
                          type="button"
                          onClick={() =>
                            openExplorerWith({
                              companyKey: analysis.companyKey || null,
                              q: dept.name,
                            })
                          }
                          className="group block w-full text-left"
                        >
                          <div className="flex items-center justify-between text-[13px]">
                            <span className="truncate font-medium text-[#D4D6DC] group-hover:text-[#F4F4F0]">
                              {dept.name}
                            </span>
                            <span className="font-mono-tech text-[11.5px] text-[#9A9EA6]">
                              {dept.count.toLocaleString("en-US")} ({dept.pct}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full bg-[rgba(255,255,255,0.07)]">
                            <div
                              className="h-full bg-[#22C55E] transition group-hover:bg-[#F4F4F0]"
                              style={{
                                width: `${Math.max(4, (dept.count / Math.max(1, analysis.topDepartments![0].count)) * 100)}%`,
                              }}
                            />
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {analysis.topCompanies.map((c) => (
                        <button
                          key={`${c.ats}:${c.boardToken}`}
                          type="button"
                          onClick={() => void runSearch(c.company, true)}
                          className="group block w-full text-left"
                        >
                          <div className="flex items-center justify-between text-[13px]">
                            <span className="flex items-center gap-2 truncate font-medium text-[#D4D6DC] group-hover:text-[#F4F4F0]">
                              {c.company}
                              <span className="font-mono-tech text-[9.5px] uppercase text-[#5C616B]">
                                {c.ats}
                              </span>
                            </span>
                            <span className="font-mono-tech text-[11.5px] text-[#9A9EA6] group-hover:text-[#F4F4F0]">
                              {c.count.toLocaleString("en-US")} roles ↗
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full bg-[rgba(255,255,255,0.07)]">
                            <div
                              className="h-full transition group-hover:bg-[#F4F4F0]"
                              style={{
                                width: `${Math.max(4, (c.count / Math.max(1, analysis.topCompanies[0]?.count || 1)) * 100)}%`,
                                backgroundColor: activeColor,
                              }}
                            />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Clickable Skills & AI Terms */}
                <div className="reticle-panel p-5 lg:col-span-6">
                  <div className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                    SKILLS &amp; AI SIGNALS IN LIVE DESCRIPTIONS (CLICK ANY CHIP TO FILTER)
                  </div>

                  {analysis.aiTermsTop.length > 0 && (
                    <div className="mt-4">
                      <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#F59E0B]">
                        TOP AI / LLM TERMS CITED
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {analysis.aiTermsTop.map((t) => (
                          <button
                            key={t.name}
                            type="button"
                            onClick={() =>
                              openExplorerWith({
                                ...explorerPatchForCurrentAnalysis(),
                                aiTerm: t.name,
                              })
                            }
                            className="border border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.08)] px-2.5 py-1 font-mono-tech text-[11px] text-[#F59E0B] transition hover:bg-[rgba(245,158,11,0.2)]"
                          >
                            {t.name} · {t.pct}% ({t.count.toLocaleString("en-US")})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {analysis.topSkillsToUnlock.length > 0 && (
                    <div className="mt-4">
                      <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                        MOST REQUESTED TECHNICAL &amp; DOMAIN SKILLS
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {analysis.topSkillsToUnlock.map((sk) => (
                          <button
                            key={sk.name}
                            type="button"
                            onClick={() =>
                              openExplorerWith({
                                ...explorerPatchForCurrentAnalysis(),
                                skill: sk.name,
                              })
                            }
                            className="border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-2.5 py-1 font-mono-tech text-[11px] text-[#D4D6DC] transition hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                          >
                            {sk.name} · {sk.pct}% ({sk.count.toLocaleString("en-US")})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Benchmark Ledger & Honest Live Community Checks */}
            <section className="reticle-panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLedgerTab("benchmark")}
                    className={`border px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.05em] ${
                      ledgerTab === "benchmark"
                        ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                        : "border-[rgba(255,255,255,0.14)] text-[#9A9EA6] hover:text-[#F4F4F0]"
                    }`}
                  >
                    20 Benchmark Roles
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerTab("community")}
                    className={`border px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.05em] ${
                      ledgerTab === "community"
                        ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                        : "border-[rgba(255,255,255,0.14)] text-[#9A9EA6] hover:text-[#F4F4F0]"
                    }`}
                  >
                    Live Community Checks ({community.totalChecks.toLocaleString("en-US")})
                  </button>
                </div>
                <span className="font-mono-tech text-[10.5px] text-[#5C616B]">
                  CLICK ANY ROW TO INSPECT LIVE ROLES
                </span>
              </div>

              {ledgerTab === "benchmark" ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[rgba(255,255,255,0.08)] bg-[#090B0E] font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
                        <th className="px-4 py-2.5">ROLE</th>
                        <th className="px-4 py-2.5 text-right">OPEN ROLES</th>
                        <th className="px-4 py-2.5 text-right">BOARDS</th>
                        <th className="px-4 py-2.5 text-right">AI %</th>
                        <th className="px-4 py-2.5 text-right">SENIOR+ %</th>
                        <th className="px-4 py-2.5 text-right">DEMAND</th>
                        <th className="px-4 py-2.5 text-right">VERDICT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(255,255,255,0.06)]">
                      {initialLeaderboard.map((row) => {
                        const col = verdictColor(row.verdict);
                        const isCur =
                          !isGlobalMode &&
                          row.normalizedRole === analysis.normalizedRole;
                        return (
                          <tr
                            key={row.normalizedRole}
                            onClick={() => void runSearch(row.normalizedRole, true)}
                            className={`cursor-pointer transition hover:bg-[#14171D] ${
                              isCur ? "bg-[#14171D]" : ""
                            }`}
                          >
                            <td className="px-4 py-2.5 text-[13.5px] font-medium text-[#F4F4F0]">
                              {row.normalizedRole}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[12px] text-[#F4F4F0]">
                              {row.openRoles.toLocaleString("en-US")}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[12px] text-[#9A9EA6]">
                              {row.companiesHiring.toLocaleString("en-US")}/
                              {meta.totalBoards.toLocaleString("en-US")}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[12px] text-[#F59E0B]">
                              {row.aiRequiredPct.toFixed(1)}%
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[12px] text-[#D4D6DC]">
                              {row.seniorPlusPct.toFixed(1)}%
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[12px] text-[#F4F4F0]">
                              {row.demandScore}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono-tech text-[10.5px] font-semibold uppercase">
                              <span style={{ color: col }}>{row.verdictLabel}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-5">
                  {community.recentChecks.length === 0 ? (
                    <div className="font-mono-tech text-[12px] text-[#9A9EA6]">
                      0 live community checks logged yet. Every real search above records honestly to Cloudflare D1 (zero seeded fake counts).
                    </div>
                  ) : (
                    <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                      {community.recentChecks.map((item, idx) => (
                        <button
                          key={`${item.query}-${idx}`}
                          type="button"
                          onClick={() => void runSearch(item.normalizedRole, false)}
                          className="flex w-full items-center justify-between py-2.5 text-left hover:bg-[#14171D]"
                        >
                          <span className="text-[13.5px] font-medium text-[#F4F4F0]">
                            {item.normalizedRole}
                          </span>
                          <span className="font-mono-tech text-[11px] text-[#9A9EA6]">
                            {item.openRoles.toLocaleString("en-US")} roles · {item.verdict}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 6-ATS Methodology & Transparency Panel */}
            <section className="reticle-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  METHODOLOGY · 6 OFFICIAL PUBLIC ATS APIs · ZERO SCRAPED AGGREGATORS
                </span>
                <span className="inline-flex items-center gap-1 font-mono-tech text-[10.5px] text-[#22C55E]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  100% Live-Verifiable via /api/verify-job
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {meta.sources.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => openExplorerWith({ ats: src.label })}
                    className="border border-[rgba(255,255,255,0.09)] bg-[#090B0E] p-3 text-left transition hover:border-[#F4F4F0]"
                  >
                    <div className="font-mono-tech text-[10.5px] uppercase text-[#9A9EA6]">
                      {src.label}
                    </div>
                    <div className="mt-1 font-display text-[22px] font-bold text-[#F4F4F0]">
                      {src.jobs.toLocaleString("en-US")}
                    </div>
                    <div className="font-mono-tech text-[10.5px] text-[#5C616B]">
                      {src.boards.toLocaleString("en-US")} verified boards ↗
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-3 font-mono-tech text-[10.5px] text-[#5C616B]">
                Direct-employer board discovery powered in part by{" "}
                <a
                  href="https://github.com/storesignalhq/ats-job-boards"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#9A9EA6] underline hover:text-[#F4F4F0]"
                >
                  storesignalhq/ats-job-boards
                </a>{" "}
                (CC-BY-4.0) + live official ATS APIs (Greenhouse, Ashby, Lever, SmartRecruiters, Recruitee, Pinpoint). Aggregators and staffing farms excluded.
              </p>
            </section>
          </>
        )}

        {/* TAB 02: FULL 193,102-JOB EXPLORER */}
        {activeTab === "explorer" && (
          <JobExplorer
            compactIndex={compactIndex}
            loadingIndex={loadingIndex}
            totalJobsCount={meta.totalJobs}
            totalBoardsCount={meta.totalBoards}
            filters={explorerFilters}
            onChangeFilters={(patch) =>
              setExplorerFilters((prev) => ({ ...prev, ...patch }))
            }
            onResetFilters={() =>
              setExplorerFilters({ ...DEFAULT_EXPLORER_FILTERS })
            }
            onSelectJob={(job) => setSelectedJob(job)}
          />
        )}

        {/* TAB 03: 2,986-COMPANY LIVE BOARD DIRECTORY */}
        {activeTab === "boards" && (
          <BoardDirectory
            boards={allBoards}
            totalBoardsCount={meta.totalBoards}
            fetchedAtEt={meta.fetchedAtEt}
            boardCache={boardProofCache}
            onCacheBoardProof={(key, proof) =>
              setBoardProofCache((prev) => ({ ...prev, [key]: proof }))
            }
            onBrowseCompany={(companyKey) =>
              openExplorerWith({ companyKey })
            }
            onInspectCompany={(companyName) => {
              void runSearch(companyName, true);
            }}
          />
        )}

        {/* TAB 04: ROLE VS ROLE COMPARATOR */}
        {activeTab === "compare" && (
          <RoleComparator
            leaderboard={initialLeaderboard}
            roleAName={compareA}
            roleBName={compareB}
            onChangeA={setCompareA}
            onChangeB={setCompareB}
            onSwap={() => {
              setCompareA(compareB);
              setCompareB(compareA);
            }}
            onExploreRole={(roleLabel) => openExplorerWith({ roleId: roleLabel })}
          />
        )}
      </main>

      {/* Locked 4-Link Footer */}
      <footer className="mt-10 border-t border-[rgba(255,255,255,0.09)] bg-[#090B0E]">
        <div className="mx-auto flex max-w-[1340px] flex-col items-start justify-between gap-3 px-4 py-6 sm:flex-row sm:items-center sm:px-5">
          <div className="font-mono-tech text-[11px] text-[#9A9EA6]">
            Open-source JobGTM · {meta.totalBoards.toLocaleString("en-US")} verified boards · 6 official ATS APIs · Synced {meta.fetchedAtEt}
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono-tech text-[11.5px] text-[#D4D6DC]">
            <a
              href="https://github.com/adi0900/jobgtm"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white hover:underline"
            >
              GitHub (jobgtm)
            </a>
            <a
              href="https://x.com/Motion_Viz"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white hover:underline"
            >
              X @Motion_Viz
            </a>
            <a
              href="https://instagram.com/motion_vizofficial"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white hover:underline"
            >
              IG @motion_vizofficial
            </a>
            <a
              href="https://motionwiki.com/guides/open-source-content-engine?c=MV023&utm_source=jobgtm&utm_medium=tool&utm_campaign=mv023"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white hover:underline"
            >
              MotionWiki
            </a>
          </div>
        </div>
      </footer>

      {/* Slide-Over Live ATS Job Verification Drawer */}
      <JobVerifyDrawer
        job={selectedJob}
        onClose={() => setSelectedJob(null)}
        cache={jobProofCache}
        onCacheProof={(key, proof) =>
          setJobProofCache((prev) => ({ ...prev, [key]: proof }))
        }
        onFilterSkill={(skill) => openExplorerWith({ skill })}
        onFilterAiTerm={(aiTerm) => openExplorerWith({ aiTerm })}
        onFilterCompany={(companyKey) => openExplorerWith({ companyKey })}
      />
    </div>
  );
};
