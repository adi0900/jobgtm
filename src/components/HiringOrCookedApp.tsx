import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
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
import type { AtsSourceSummary } from "../lib/greenhouse";
import {
  DEFAULT_EXPLORER_FILTERS,
  loadCompactIndex,
  materializeJob,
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
  globalJuniorCount: number;
  sources: AtsSourceSummary[];
}

interface HiringOrCookedAppProps {
  initialAnalysis: RoleAnalysisResult;
  initialLeaderboard: RoleAnalysisResult[];
  initialPresets: Record<string, RoleAnalysisResult>;
  initialCommunity: CommunitySummary;
  meta: AppMeta;
  boards: BoardDirectoryRow[];
}

type WorkspaceTab = "radar" | "explorer" | "boards" | "compare";

const QUICK_CHIPS = [
  { label: "Frontend Dev", query: "Frontend Dev" },
  { label: "Product Designer", query: "Product Designer" },
  { label: "Copywriter", query: "Copywriter" },
  { label: "Video Editor", query: "Video Editor" },
  { label: "Product Manager", query: "Product Manager" },
  { label: "Junior Dev", query: "Junior Dev" },
  { label: "AI / ML Engineer", query: "AI / ML Engineer" },
  { label: "Recruiter", query: "Recruiter" },
  { label: "QA Engineer", query: "QA Engineer" },
  { label: "Plumber", query: "Plumber" },
];

const SUGGESTED_FALLBACKS = [
  "OpenAI",
  "SpaceX",
  "Frontend Dev",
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

export const HiringOrCookedApp: React.FC<HiringOrCookedAppProps> = ({
  initialAnalysis,
  initialLeaderboard,
  initialPresets,
  initialCommunity,
  meta,
  boards: initialBoards,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("radar");
  const [queryInput, setQueryInput] = useState(initialAnalysis.query || "Frontend Dev");
  const [analysis, setAnalysis] = useState<RoleAnalysisResult>(initialAnalysis);
  const [community, setCommunity] = useState<CommunitySummary>(initialCommunity);
  const [compactIndex, setCompactIndex] = useState<HydratedCompactIndex | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(false);

  // Command palette / inline autocomplete
  const [acOpen, setAcOpen] = useState(false);
  const [acCursor, setAcCursor] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Explorer filters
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

  // Silent background preload of compact v2 columnar index (~708 KB Brotli)
  const ensureCompactIndex = useCallback(async (): Promise<HydratedCompactIndex> => {
    if (compactIndex) return compactIndex;
    setLoadingIndex(true);
    try {
      const h = await loadCompactIndex();
      setCompactIndex(h);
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
      win.requestIdleCallback(trigger, { timeout: 180 });
    } else {
      const id = window.setTimeout(trigger, 100);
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

  // Global keyboard shortcuts: Cmd/Ctrl+K or "/" focuses universal command search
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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

  const runSearch = useCallback(
    async (raw: string, logToCommunity = true) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      setQueryInput(trimmed);
      setAcOpen(false);
      setActiveTab("radar");

      // Update URL cleanly without reload
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("q", trimmed);
        window.history.replaceState({}, "", nextUrl.toString());
      } catch {}

      const preset = initialPresets[trimmed.toLowerCase()];
      if (preset && !compactIndex) {
        setAnalysis(preset);
        if (logToCommunity) recordCheck(preset, trimmed);
        return;
      }

      const h = await ensureCompactIndex();
      const res = resolveAndAnalyzeCompact(trimmed, h);
      setAnalysis(res);
      if (logToCommunity && res.openRoles > 0) {
        recordCheck(res, trimmed);
      }
    },
    [compactIndex, ensureCompactIndex, initialPresets, recordCheck],
  );

  // Respect initial ?q= or ?role= URL param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get("q") || params.get("role");
    if (initialQ && initialQ.trim().toLowerCase() !== "frontend dev") {
      void runSearch(initialQ, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const suggestions = useMemo(
    () =>
      getAutocompleteSuggestions(
        queryInput,
        compactIndex,
        initialLeaderboard,
        initialBoards,
      ),
    [queryInput, compactIndex, initialLeaderboard, initialBoards],
  );

  // Helper: build Explorer filter slice matching the current active analysis
  const baseExplorerForAnalysis = useCallback(
    (a: RoleAnalysisResult): Partial<ExplorerFilters> => {
      if (a.entityKind === "company" && a.companyKey) {
        return { ...DEFAULT_EXPLORER_FILTERS, companyKey: a.companyKey };
      }
      if (a.entityKind === "skill") {
        return {
          ...DEFAULT_EXPLORER_FILTERS,
          skill: a.skillFilter || null,
          aiTerm: a.aiTermFilter || null,
        };
      }
      if (a.entityKind === "location") {
        if (a.locationFilter === "Remote") {
          return { ...DEFAULT_EXPLORER_FILTERS, remoteOnly: true };
        }
        return {
          ...DEFAULT_EXPLORER_FILTERS,
          locationQuery: a.locationFilter || a.normalizedRole,
        };
      }
      if (a.roleId) {
        return { ...DEFAULT_EXPLORER_FILTERS, roleId: a.normalizedRole };
      }
      if (a.entityKind === "physical_trade") {
        return { ...DEFAULT_EXPLORER_FILTERS, q: a.query };
      }
      return { ...DEFAULT_EXPLORER_FILTERS, q: a.query };
    },
    [],
  );

  const jumpToExplorer = useCallback(
    (override: Partial<ExplorerFilters>) => {
      void ensureCompactIndex();
      setExplorerFilters({
        ...DEFAULT_EXPLORER_FILTERS,
        ...override,
        page: 1,
      });
      setActiveTab("explorer");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [ensureCompactIndex],
  );

  const handleSelectSuggestion = async (item: AutocompleteItem) => {
    setAcOpen(false);
    if (item.kind === "LIVE_JOB" && item.jobIdx !== undefined && compactIndex) {
      const job = materializeJob(compactIndex, item.jobIdx);
      setSelectedJob({ ...job, jobIdx: item.jobIdx });
      return;
    }
    await runSearch(item.query, true);
  };

  const handlePingConsoleBoard = async () => {
    if (!analysis.companyKey || !analysis.companyToken || !analysis.companyAts) return;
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
      const slug = analysis.normalizedRole
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      a.href = url;
      a.download = `jobgtm-${slug || "receipt"}-2400x1350.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setExportingPng(false);
    }
  };

  const handleShareX = () => {
    const shareUrl = `https://jobgtm.motionviz.workers.dev/?q=${encodeURIComponent(
      analysis.normalizedRole,
    )}&utm_source=x_user_share&utm_campaign=mv023`;
    const text = `${analysis.normalizedRole}: ${analysis.verdictLabel} (${analysis.openRoles.toLocaleString(
      "en-US",
    )} live roles across ${analysis.companiesHiring}/${analysis.totalBoards} official ATS boards, ${analysis.aiRequiredPct.toFixed(
      1,
    )}% AI mention, ${analysis.seniorPlusPct.toFixed(1)}% Senior+). Verify live:`;
    window.open(
      `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(
        shareUrl,
      )}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const accentColor = verdictColor(analysis.verdict);
  const activeBoardProof = analysis.companyKey
    ? boardProofCache[analysis.companyKey]
    : undefined;

  const chipCounts = useMemo(() => {
    const map: Record<string, { count: number; color: string }> = {};
    for (const chip of QUICK_CHIPS) {
      const p = initialPresets[chip.query.toLowerCase()];
      if (p) map[chip.label] = { count: p.openRoles, color: verdictColor(p.verdict) };
    }
    return map;
  }, [initialPresets]);

  return (
    <div className="min-h-screen text-[#F4F4F0]">
      {/* Sticky 54px Precision Telemetry Header */}
      <header className="sticky top-0 z-40 border-b border-[rgba(255,255,255,0.09)] bg-[#07080A]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[54px] max-w-[1360px] items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left Wordmark (100% unclipped at 320px & 390px) */}
          <button
            type="button"
            onClick={() => setActiveTab("radar")}
            className="flex shrink-0 items-center gap-1.5 text-left"
          >
            <span className="font-display text-[14px] font-bold tracking-[-0.02em] text-[#F4F4F0] sm:text-[15px]">
              JOBGTM
            </span>
            <span className="hidden font-mono-tech text-[10px] uppercase tracking-[0.06em] text-[#9A9EA6] min-[380px]:inline sm:text-[11px]">
              / HIRING OR COOKED
            </span>
          </button>

          {/* Center 4-Mode Switcher (Desktop) */}
          <nav
            aria-label="Workspace modes"
            className="hidden items-center gap-1 lg:flex"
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
                className={`h-8 border px-3 font-mono-tech text-[11px] tracking-[0.06em] transition ${
                  activeTab === tab
                    ? "border-[#F4F4F0] bg-[#14171D] font-semibold text-[#F4F4F0]"
                    : "border-transparent text-[#9A9EA6] hover:border-[rgba(255,255,255,0.16)] hover:text-[#F4F4F0]"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right Controls: Cmd+K + Clickable Telemetry Pill */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("radar");
                searchInputRef.current?.focus();
                setAcOpen(true);
              }}
              className="flex h-8 items-center gap-1.5 border border-[rgba(255,255,255,0.2)] bg-[#0D0F13] px-2 font-mono-tech text-[10.5px] text-[#D4D6DC] hover:border-[#F4F4F0] sm:px-2.5"
              aria-label="Command Search"
            >
              <Command className="h-3 w-3" />
              <span className="hidden sm:inline">K</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("boards")}
              className="flex h-8 items-center gap-1.5 border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.08)] px-2 font-mono-tech text-[10px] text-[#22C55E] transition hover:border-[#22C55E] sm:px-2.5 sm:text-[11px]"
              title="Inspect all 136 live company ATS boards"
            >
              <span className="live-dot" />
              <span className="hidden md:inline">
                {meta.totalBoards} BOARDS · {meta.totalJobs.toLocaleString("en-US")} LIVE JOBS · ET
              </span>
              <span className="md:hidden">
                {meta.totalBoards} · {(meta.totalJobs / 1000).toFixed(1)}K
              </span>
            </button>
          </div>
        </div>

        {/* Mobile/Tablet 4-Tab Hairline Strip */}
        <div className="flex overflow-x-auto border-t border-[rgba(255,255,255,0.08)] bg-[#090B0E] px-3 lg:hidden">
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
              className={`min-h-[40px] shrink-0 border-b-2 px-3.5 font-mono-tech text-[11px] tracking-[0.06em] ${
                activeTab === tab
                  ? "border-[#F4F4F0] font-semibold text-[#F4F4F0]"
                  : "border-transparent text-[#9A9EA6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Workspace Container */}
      <main className="mx-auto max-w-[1360px] space-y-5 px-3 py-5 sm:px-6 sm:py-6">
        {activeTab === "radar" && (
          <>
            {/* Universal Command Search Bar + Quick-Test Chips */}
            <section className="space-y-3">
              <div className="relative">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch(queryInput, true);
                  }}
                  className="reticle-panel flex items-center bg-[#090B0E]"
                >
                  <Search className="ml-3.5 h-4 w-4 shrink-0 text-[#9A9EA6]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={queryInput}
                    onFocus={() => setAcOpen(true)}
                    onBlur={() => setTimeout(() => setAcOpen(false), 180)}
                    onChange={(e) => {
                      setQueryInput(e.target.value);
                      setAcOpen(true);
                      setAcCursor(0);
                    }}
                    onKeyDown={(e) => {
                      if (!acOpen || suggestions.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setAcCursor((c) => (c + 1) % suggestions.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setAcCursor(
                          (c) => (c - 1 + suggestions.length) % suggestions.length,
                        );
                      } else if (e.key === "Escape") {
                        setAcOpen(false);
                      }
                    }}
                    placeholder="Search any role, company (OpenAI, SpaceX), skill (Claude, Rust), or Remote..."
                    aria-label="Universal role, company, skill, and location search"
                    className="h-[48px] w-full bg-transparent px-3 text-[15px] text-[#F4F4F0] placeholder-[#5C616B] focus:outline-none sm:h-[52px]"
                  />
                  {queryInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setQueryInput("");
                        searchInputRef.current?.focus();
                        setAcOpen(true);
                      }}
                      className="mr-2 flex h-7 w-7 items-center justify-center text-[#9A9EA6] hover:text-[#F4F4F0]"
                      aria-label="Clear search query"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="submit"
                    className="mr-1.5 flex h-[38px] shrink-0 items-center gap-1.5 bg-[#F4F4F0] px-4 font-mono-tech text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#07080A] transition hover:bg-white sm:h-[40px]"
                  >
                    Inspect
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </form>

                {/* Instant Grouped Autocomplete Dropdown */}
                {acOpen && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 border border-[rgba(255,255,255,0.22)] bg-[#0D0F13] shadow-2xl">
                    <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.08)] bg-[#090B0E] px-3.5 py-1.5 font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
                      <span>INSTANT MULTI-ENTITY INDEX ({meta.totalJobs.toLocaleString("en-US")} LIVE JOBS)</span>
                      <span>↑↓ NAVIGATE · ENTER SELECT</span>
                    </div>
                    <div className="max-h-[340px] divide-y divide-[rgba(255,255,255,0.06)] overflow-y-auto">
                      {suggestions.map((item, idx) => (
                        <button
                          key={`${item.kind}-${item.label}-${idx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            void handleSelectSuggestion(item);
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                            idx === acCursor ? "bg-[#14171D]" : "hover:bg-[#14171D]"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`shrink-0 border px-1.5 py-0.5 font-mono-tech text-[9.5px] font-semibold uppercase ${
                                item.kind === "COMPANY"
                                  ? "border-[rgba(34,197,94,0.4)] text-[#22C55E]"
                                  : item.kind === "SKILL"
                                    ? "border-[rgba(245,158,11,0.4)] text-[#F59E0B]"
                                    : item.kind === "LOCATION"
                                      ? "border-[rgba(56,189,248,0.4)] text-[#38BDF8]"
                                      : item.kind === "LIVE_JOB"
                                        ? "border-[rgba(244,244,240,0.4)] text-[#F4F4F0]"
                                        : "border-[rgba(255,255,255,0.2)] text-[#9A9EA6]"
                              }`}
                            >
                              {item.kind.replace("_", " ")}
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

              {/* 10 Quick-Test Chips with Live Count + Semantic Verdict Dot */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible">
                {QUICK_CHIPS.map((chip) => {
                  const info = chipCounts[chip.label];
                  const isActive =
                    analysis.query.toLowerCase() === chip.query.toLowerCase() ||
                    analysis.normalizedRole.toLowerCase() === chip.label.toLowerCase();
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => void runSearch(chip.query, true)}
                      className={`flex min-h-[34px] shrink-0 items-center gap-2 border px-2.5 font-mono-tech text-[11px] transition ${
                        isActive
                          ? "border-[#F4F4F0] bg-[#14171D] text-[#F4F4F0]"
                          : "border-[rgba(255,255,255,0.1)] bg-[#0D0F13] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.28)] hover:text-[#F4F4F0]"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: info?.color || "#9A9EA6" }}
                      />
                      <span>{chip.label}</span>
                      {info && (
                        <span className="text-[10px] text-[#5C616B]">
                          {info.count.toLocaleString("en-US")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Asymmetric Above-the-Fold Split (5fr Verdict Console / 7fr Interactive 2D Radar) */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left 5fr: Active Role / Entity Verdict Console */}
              <div className="reticle-panel flex flex-col justify-between p-5 lg:col-span-5">
                <div>
                  <div className="flex items-center justify-between gap-2 font-mono-tech text-[10.5px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                    <span>
                      {analysis.entityKind === "company"
                        ? "OFFICIAL EMPLOYER BOARD"
                        : analysis.entityKind === "skill"
                          ? "SKILL / AI SIGNAL"
                          : analysis.entityKind === "location"
                            ? "LOCATION SLICE"
                            : "ACTIVE MARKET VERDICT"}
                    </span>
                    <span
                      className="border px-2 py-0.5 font-semibold"
                      style={{
                        color: accentColor,
                        borderColor: accentColor,
                        backgroundColor: `${accentColor}1A`,
                      }}
                    >
                      {analysis.verdictLabel}
                    </span>
                  </div>

                  <h1 className="mt-3 font-display text-[32px] font-bold leading-[1.04] tracking-[-0.04em] text-[#F4F4F0] sm:text-[42px]">
                    {analysis.normalizedRole}
                  </h1>

                  <p className="mt-3 text-[14.5px] leading-relaxed text-[#9A9EA6]">
                    {analysis.verdictSummary}
                  </p>

                  {/* NO_MATCH Suggested Entities */}
                  {analysis.verdict === "NO_MATCH" && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {SUGGESTED_FALLBACKS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void runSearch(s, true)}
                          className="border border-[rgba(255,255,255,0.2)] bg-[#14171D] px-2.5 py-1 font-mono-tech text-[11px] text-[#F4F4F0] hover:border-[#F4F4F0]"
                        >
                          Try &quot;{s}&quot;
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Calibrated Demand Index Bar */}
                  {analysis.verdict !== "NO_MATCH" && (
                    <div className="mt-5 border-t border-[rgba(255,255,255,0.08)] pt-4">
                      <div className="flex items-baseline justify-between">
                        <span className="font-mono-tech text-[10.5px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                          DEMAND INDEX (0-100)
                        </span>
                        <span className="font-display text-[28px] font-bold tabular-nums text-[#F4F4F0]">
                          {analysis.demandScore}
                          <span className="ml-1 font-mono-tech text-[12px] font-normal text-[#5C616B]">
                            /100
                          </span>
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full bg-[#14171D]">
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${Math.max(2, analysis.demandScore)}%`,
                            backgroundColor: accentColor,
                          }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between font-mono-tech text-[9.5px] text-[#5C616B]">
                        <span>0</span>
                        <span>25</span>
                        <span>50</span>
                        <span>75</span>
                        <span>100</span>
                      </div>
                    </div>
                  )}

                  {/* Company Board Live API Ping Button */}
                  {analysis.entityKind === "company" && analysis.companyKey && (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePingConsoleBoard()}
                        disabled={pingingConsoleBoard}
                        className="inline-flex min-h-[36px] items-center gap-1.5 border border-[rgba(34,197,94,0.45)] bg-[rgba(34,197,94,0.1)] px-3 font-mono-tech text-[11px] font-semibold uppercase text-[#22C55E] hover:bg-[rgba(34,197,94,0.2)]"
                      >
                        {pingingConsoleBoard ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Radio className="h-3.5 w-3.5" />
                        )}
                        Ping Live {analysis.companyAts} API
                      </button>
                      {activeBoardProof?.live && (
                        <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#22C55E]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          HTTP {activeBoardProof.httpStatus} · {activeBoardProof.latencyMs}ms ·{" "}
                          {activeBoardProof.liveJobCount?.toLocaleString("en-US")} LIVE
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 1-Tap Action Strip */}
                <div className="mt-5 grid grid-cols-2 gap-2 border-t border-[rgba(255,255,255,0.08)] pt-4">
                  <button
                    type="button"
                    disabled={analysis.openRoles === 0}
                    onClick={() => jumpToExplorer(baseExplorerForAnalysis(analysis))}
                    className="col-span-2 flex min-h-[42px] items-center justify-center gap-2 bg-[#F4F4F0] px-3 font-mono-tech text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[#07080A] transition hover:bg-white disabled:opacity-40"
                  >
                    Explore All {analysis.openRoles.toLocaleString("en-US")} Live Jobs
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadReceipt()}
                    disabled={exportingPng}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 border border-[rgba(255,255,255,0.18)] bg-[#14171D] px-2.5 font-mono-tech text-[10.5px] uppercase text-[#F4F4F0] hover:border-[#F4F4F0]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingPng ? "Rendering..." : "Receipt PNG"}
                  </button>
                  <button
                    type="button"
                    onClick={handleShareX}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 border border-[rgba(255,255,255,0.18)] bg-[#14171D] px-2.5 font-mono-tech text-[10.5px] uppercase text-[#F4F4F0] hover:border-[#F4F4F0]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share on X
                  </button>
                </div>
              </div>

              {/* Right 7fr: Signature Interactive 2D Market Reality Radar */}
              <div className="lg:col-span-7">
                <MarketRadar
                  leaderboard={initialLeaderboard}
                  activeRoleLabel={analysis.normalizedRole}
                  onSelectRole={(roleLabel) => void runSearch(roleLabel, true)}
                />
              </div>
            </section>

            {/* 4 Tactile Clickable KPI Telemetry Cards (Zero Dead Boxes!) */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* 01 Live Open Roles */}
              <button
                type="button"
                onClick={() => jumpToExplorer(baseExplorerForAnalysis(analysis))}
                className="reticle-panel reticle-interactive p-4 text-left"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>01 LIVE OPEN ROLES</span>
                  <span className="text-[#5C616B]">FILTER ↗</span>
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none tabular-nums text-[#F4F4F0] sm:text-[38px]">
                  {analysis.openRoles.toLocaleString("en-US")}
                </div>
                <div className="mt-2 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.companiesHiring} / {analysis.totalBoards} boards ({analysis.shareOfIndexPct}%)
                </div>
              </button>

              {/* 02 AI / LLM Mention Rate */}
              <button
                type="button"
                onClick={() =>
                  jumpToExplorer({
                    ...baseExplorerForAnalysis(analysis),
                    aiMode: "AI_ONLY",
                  })
                }
                className="reticle-panel reticle-interactive p-4 text-left"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>02 AI / LLM MENTION RATE</span>
                  <span className="text-[#F59E0B]">FILTER ↗</span>
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none tabular-nums text-[#F59E0B] sm:text-[38px]">
                  {analysis.openRoles > 0 ? `${analysis.aiRequiredPct.toFixed(1)}%` : "N/A"}
                </div>
                <div className="mt-2 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.aiRequiredCount.toLocaleString("en-US")} posts cite AI, LLM, or agents
                </div>
              </button>

              {/* 03 Senior+ Squeeze (with clickable Junior split) */}
              <div className="reticle-panel reticle-interactive flex flex-col justify-between p-4 text-left">
                <button
                  type="button"
                  onClick={() =>
                    jumpToExplorer({
                      ...baseExplorerForAnalysis(analysis),
                      seniority: "senior_plus",
                    })
                  }
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                    <span>03 SENIOR+ SQUEEZE</span>
                    <span className="text-[#5C616B]">FILTER ↗</span>
                  </div>
                  <div className="mt-2 font-display text-[30px] font-bold leading-none tabular-nums text-[#F4F4F0] sm:text-[38px]">
                    {analysis.openRoles > 0 ? `${analysis.seniorPlusPct.toFixed(1)}%` : "N/A"}
                  </div>
                </button>
                <div className="mt-2 flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                  <span className="text-[#9A9EA6]">
                    {analysis.seniorPlusCount.toLocaleString("en-US")} Sr+
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      jumpToExplorer({
                        ...baseExplorerForAnalysis(analysis),
                        seniority: "junior",
                      })
                    }
                    className="border border-[rgba(255,255,255,0.16)] bg-[#090B0E] px-1.5 py-0.5 text-[10px] text-[#38BDF8] hover:border-[#38BDF8]"
                  >
                    Junior: {analysis.juniorEntryPct.toFixed(1)}% ↗
                  </button>
                </div>
              </div>

              {/* 04 7-Day Freshness */}
              <button
                type="button"
                onClick={() =>
                  jumpToExplorer({
                    ...baseExplorerForAnalysis(analysis),
                    freshness: "7d",
                  })
                }
                className="reticle-panel reticle-interactive p-4 text-left"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                  <span>04 7-DAY FRESHNESS</span>
                  <span className="text-[#22C55E]">FILTER ↗</span>
                </div>
                <div className="mt-2 font-display text-[30px] font-bold leading-none tabular-nums text-[#22C55E] sm:text-[38px]">
                  {analysis.openRoles > 0 ? `${analysis.fresh7dPct.toFixed(1)}%` : "N/A"}
                </div>
                <div className="mt-2 font-mono-tech text-[11px] text-[#9A9EA6]">
                  {analysis.fresh7dCount.toLocaleString("en-US")} updated &lt;=7d ·{" "}
                  {analysis.fresh30dPct.toFixed(1)}% &lt;=30d
                </div>
              </button>
            </section>

            {/* Evidence Split Band (5fr Clickable Company Bars / 7fr Company-Diversified Live Openings) */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left 5fr: Top Hiring Boards (or Top Departments for Company View) */}
              <div className="reticle-panel p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                    {analysis.entityKind === "company"
                      ? `TOP DEPARTMENTS AT ${analysis.normalizedRole.toUpperCase()}`
                      : "TOP HIRING BOARDS (CLICK TO FILTER)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("boards")}
                    className="font-mono-tech text-[10.5px] text-[#38BDF8] hover:underline"
                  >
                    All 136 Boards ↗
                  </button>
                </div>

                {analysis.entityKind === "company" &&
                analysis.topDepartments &&
                analysis.topDepartments.length > 0 ? (
                  <div className="mt-4 space-y-2.5">
                    {analysis.topDepartments.slice(0, 7).map((dept) => {
                      const maxD = analysis.topDepartments![0].count || 1;
                      return (
                        <button
                          key={dept.name}
                          type="button"
                          onClick={() =>
                            jumpToExplorer({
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
                              {dept.count} ({dept.pct.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full bg-[#14171D]">
                            <div
                              className="h-full bg-[#F4F4F0] transition-all group-hover:bg-[#22C55E]"
                              style={{ width: `${Math.max(4, (dept.count / maxD) * 100)}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : analysis.topCompanies.length > 0 ? (
                  <div className="mt-4 space-y-2.5">
                    {analysis.topCompanies.slice(0, 7).map((c) => {
                      const maxC = analysis.topCompanies[0].count || 1;
                      const companyKey = `${c.ats}:${c.boardToken}`;
                      return (
                        <button
                          key={companyKey}
                          type="button"
                          onClick={() =>
                            jumpToExplorer({
                              ...baseExplorerForAnalysis(analysis),
                              companyKey,
                            })
                          }
                          className="group block w-full text-left"
                        >
                          <div className="flex items-center justify-between text-[13.5px]">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-medium text-[#F4F4F0] group-hover:underline">
                                {c.company}
                              </span>
                              <span className="font-mono-tech text-[9.5px] uppercase text-[#5C616B]">
                                {c.ats}
                              </span>
                            </span>
                            <span className="font-mono-tech text-[12px] font-semibold text-[#D4D6DC]">
                              {c.count.toLocaleString("en-US")}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full bg-[#14171D]">
                            <div
                              className="h-full bg-[#F4F4F0] transition-all group-hover:bg-[#22C55E]"
                              style={{ width: `${Math.max(4, (c.count / maxC) * 100)}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-4 text-[13px] text-[#9A9EA6]">
                    No active boards matched this query.
                  </p>
                )}

                {/* Clickable Survival Skills & AI Keywords */}
                {(analysis.topSkillsToUnlock.length > 0 ||
                  analysis.aiTermsTop.length > 0) && (
                  <div className="mt-5 border-t border-[rgba(255,255,255,0.08)] pt-4">
                    <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
                      SURVIVAL SKILLS &amp; AI SIGNALS (CLICK TO FILTER)
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {analysis.aiTermsTop.slice(0, 4).map((t) => (
                        <button
                          key={`ai-${t.name}`}
                          type="button"
                          onClick={() =>
                            jumpToExplorer({
                              ...baseExplorerForAnalysis(analysis),
                              aiTerm: t.name,
                            })
                          }
                          className="border border-[rgba(245,158,11,0.38)] bg-[rgba(245,158,11,0.08)] px-2 py-1 font-mono-tech text-[11px] text-[#F59E0B] hover:bg-[rgba(245,158,11,0.2)]"
                        >
                          {t.name} · {t.pct.toFixed(0)}%
                        </button>
                      ))}
                      {analysis.topSkillsToUnlock.slice(0, 6).map((s) => (
                        <button
                          key={`sk-${s.name}`}
                          type="button"
                          onClick={() =>
                            jumpToExplorer({
                              ...baseExplorerForAnalysis(analysis),
                              skill: s.name,
                            })
                          }
                          className="border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-2 py-1 font-mono-tech text-[11px] text-[#D4D6DC] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                        >
                          {s.name} · {s.pct.toFixed(0)}%
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right 7fr: Company-Diversified Live Verified Openings (Click any row -> Live Proof Drawer!) */}
              <div className="reticle-panel flex flex-col justify-between p-5 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                      LIVE VERIFIED OPENINGS (4 ATS · COMPANY-DIVERSIFIED PREVIEW)
                    </span>
                    <span className="font-mono-tech text-[10.5px] text-[#22C55E]">
                      Click any job to live-ping ATS API
                    </span>
                  </div>

                  {analysis.sampleJobs.length > 0 ? (
                    <div className="mt-3 divide-y divide-[rgba(255,255,255,0.07)] border-t border-[rgba(255,255,255,0.08)]">
                      {analysis.sampleJobs.slice(0, 6).map((job) => (
                        <button
                          key={`${job.ats}:${job.boardToken}:${job.id}`}
                          type="button"
                          onClick={() => setSelectedJob(job)}
                          className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-[#14171D] sm:px-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[14.5px] font-medium text-[#F4F4F0]">
                              {job.title}
                            </div>
                            <div className="mt-0.5 truncate font-mono-tech text-[11px] text-[#9A9EA6]">
                              {job.company} · {job.ats} · {job.location} · Updated{" "}
                              {formatShortEt(job.updatedAt)} ET
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {job.aiRequired && (
                              <span className="hidden border border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.1)] px-1.5 py-0.5 font-mono-tech text-[9.5px] text-[#F59E0B] sm:inline">
                                AI
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 border border-[rgba(34,197,94,0.38)] bg-[rgba(34,197,94,0.08)] px-2 py-1 font-mono-tech text-[10px] uppercase text-[#22C55E]">
                              <ShieldCheck className="h-3 w-3" />
                              Verify
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-6 border border-[rgba(255,255,255,0.08)] bg-[#090B0E] p-6 text-center text-[13.5px] text-[#9A9EA6]">
                      0 live openings matched this exact query across {meta.totalBoards} boards.
                    </div>
                  )}
                </div>

                {analysis.openRoles > 0 && (
                  <button
                    type="button"
                    onClick={() => jumpToExplorer(baseExplorerForAnalysis(analysis))}
                    className="mt-4 flex min-h-[40px] w-full items-center justify-center gap-2 border border-[rgba(255,255,255,0.2)] bg-[#14171D] font-mono-tech text-[11.5px] uppercase tracking-[0.06em] text-[#F4F4F0] hover:border-[#F4F4F0]"
                  >
                    Inspect All {analysis.openRoles.toLocaleString("en-US")} Matching Live Roles
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </section>

            {/* 20-Role Benchmark Ledger + Live Community Checks + Methodology */}
            <section className="reticle-panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLedgerTab("benchmark")}
                    className={`border px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.06em] ${
                      ledgerTab === "benchmark"
                        ? "border-[#F4F4F0] bg-[#14171D] font-semibold text-[#F4F4F0]"
                        : "border-transparent text-[#9A9EA6] hover:text-[#F4F4F0]"
                    }`}
                  >
                    20-Role Market Ledger
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerTab("community")}
                    className={`border px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.06em] ${
                      ledgerTab === "community"
                        ? "border-[#F4F4F0] bg-[#14171D] font-semibold text-[#F4F4F0]"
                        : "border-transparent text-[#9A9EA6] hover:text-[#F4F4F0]"
                    }`}
                  >
                    Live Community Checks ({community.totalChecks})
                  </button>
                </div>
                <span className="font-mono-tech text-[11px] text-[#5C616B]">
                  Global Index: {meta.globalAiPct.toFixed(1)}% AI mention ·{" "}
                  {(meta.globalSeniorCount / Math.max(1, meta.globalJuniorCount)).toFixed(1)}
                  -to-1 Senior+ cliff
                </span>
              </div>

              {ledgerTab === "benchmark" ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[rgba(255,255,255,0.08)] bg-[#090B0E] font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
                        <th className="px-4 py-2.5">ROLE</th>
                        <th className="px-3 py-2.5">VERDICT</th>
                        <th className="px-3 py-2.5 text-right">OPEN ROLES</th>
                        <th className="px-3 py-2.5 text-right">BOARDS</th>
                        <th className="px-3 py-2.5 text-right">AI %</th>
                        <th className="px-3 py-2.5 text-right">SENIOR+</th>
                        <th className="px-4 py-2.5 text-right">DEMAND</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(255,255,255,0.06)]">
                      {initialLeaderboard.map((row) => (
                        <tr
                          key={row.normalizedRole}
                          onClick={() => {
                            void runSearch(row.normalizedRole, true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="cursor-pointer transition hover:bg-[#14171D]"
                        >
                          <td className="px-4 py-2.5 text-[14px] font-medium text-[#F4F4F0]">
                            {row.normalizedRole}
                          </td>
                          <td className="px-3 py-2.5 font-mono-tech text-[10.5px] font-semibold uppercase">
                            <span style={{ color: verdictColor(row.verdict) }}>
                              {row.verdictLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tech text-[12.5px] text-[#F4F4F0]">
                            {row.openRoles.toLocaleString("en-US")}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tech text-[12px] text-[#9A9EA6]">
                            {row.companiesHiring}/{row.totalBoards}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tech text-[12px] text-[#F59E0B]">
                            {row.aiRequiredPct.toFixed(1)}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tech text-[12px] text-[#D4D6DC]">
                            {row.seniorPlusPct.toFixed(1)}%
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tech text-[12.5px] font-semibold text-[#F4F4F0]">
                            {row.demandScore}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-5">
                  {community.totalChecks === 0 ? (
                    <p className="font-mono-tech text-[12.5px] text-[#9A9EA6]">
                      No community checks recorded yet. Search any role, company, or skill above to log the first live check on D1.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {Object.entries(community.checksByRole).map(([role, cnt]) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => void runSearch(role, false)}
                          className="flex items-center justify-between border border-[rgba(255,255,255,0.1)] bg-[#090B0E] px-3.5 py-2.5 text-left hover:border-[#F4F4F0]"
                        >
                          <span className="text-[13.5px] font-medium text-[#F4F4F0]">
                            {role}
                          </span>
                          <span className="font-mono-tech text-[12px] text-[#22C55E]">
                            {cnt} checks
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Methodology & 4-ATS Source Breakdown */}
              <details className="border-t border-[rgba(255,255,255,0.08)] bg-[#090B0E] px-4 py-3">
                <summary className="cursor-pointer font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6] hover:text-[#F4F4F0]">
                  Methodology &amp; 4-ATS Source Breakdown ({meta.totalBoards} Boards ·{" "}
                  {meta.totalJobs.toLocaleString("en-US")} Jobs · Updated {meta.fetchedAtEt})
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5 text-[13px] text-[#9A9EA6]">
                    <p>
                      <strong className="text-[#F4F4F0]">Zero scraped aggregators:</strong>{" "}
                      Every job is pulled directly from official public employer ATS APIs with full job descriptions.
                    </p>
                    <p>
                      <strong className="text-[#F4F4F0]">Demand Index (0-100):</strong>{" "}
                      50% log-scaled open volume + 35% board breadth across {meta.totalBoards} employers + 15% 30-day freshness.
                    </p>
                    <p>
                      <strong className="text-[#F4F4F0]">AI / LLM Mention Rate:</strong>{" "}
                      Strict word-boundary scan after stripping URLs, emails, and .ai domains so everyday words never false-match.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono-tech text-[11.5px]">
                    {meta.sources.map((src) => (
                      <div
                        key={src.id}
                        className="border border-[rgba(255,255,255,0.1)] bg-[#0D0F13] p-2.5"
                      >
                        <div className="text-[#F4F4F0]">{src.label}</div>
                        <div className="mt-0.5 text-[#9A9EA6]">
                          {src.boards} boards · {src.jobs.toLocaleString("en-US")} jobs
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            </section>
          </>
        )}

        {activeTab === "explorer" && (
          <JobExplorer
            compactIndex={compactIndex}
            loadingIndex={loadingIndex}
            filters={explorerFilters}
            onChangeFilters={(next) =>
              setExplorerFilters((prev) => ({ ...prev, ...next }))
            }
            onResetFilters={() =>
              setExplorerFilters({ ...DEFAULT_EXPLORER_FILTERS })
            }
            onSelectJob={(job) => setSelectedJob(job)}
          />
        )}

        {activeTab === "boards" && (
          <BoardDirectory
            boards={initialBoards}
            fetchedAtEt={meta.fetchedAtEt}
            boardCache={boardProofCache}
            onCacheBoardProof={(key, proof) =>
              setBoardProofCache((prev) => ({ ...prev, [key]: proof }))
            }
            onBrowseCompany={(companyKey) => jumpToExplorer({ companyKey })}
            onInspectCompany={(companyName) => void runSearch(companyName, true)}
          />
        )}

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
            onExploreRole={(roleLabel) =>
              jumpToExplorer({ roleId: roleLabel })
            }
          />
        )}
      </main>

      {/* Clean Locked Footer */}
      <footer className="mt-8 border-t border-[rgba(255,255,255,0.09)] bg-[#07080A]">
        <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-3 px-3 py-6 font-mono-tech text-[11.5px] text-[#9A9EA6] sm:flex-row sm:items-center sm:px-6">
          <div>
            Open-source JobGTM · {meta.totalBoards} live boards (Greenhouse, Ashby,
            SmartRecruiters, Lever) · Updated {meta.fetchedAtEt}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[#D4D6DC]">
            <a
              href="https://github.com/adi0900/jobgtm"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#F4F4F0] hover:underline"
            >
              GitHub (jobgtm)
            </a>
            <a
              href="https://x.com/Motion_Viz"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#F4F4F0] hover:underline"
            >
              X @Motion_Viz
            </a>
            <a
              href="https://instagram.com/motion_vizofficial"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#F4F4F0] hover:underline"
            >
              IG @motion_vizofficial
            </a>
            <a
              href="https://motionwiki.com/guides/open-source-content-engine?c=MV023&utm_source=jobgtm&utm_medium=tool&utm_campaign=mv023"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#F4F4F0] hover:underline"
            >
              MotionWiki
            </a>
          </div>
        </div>
      </footer>

      {/* Slide-Over Live Job Verification Dossier Drawer */}
      <JobVerifyDrawer
        job={selectedJob}
        onClose={() => setSelectedJob(null)}
        onFilterSkill={(skill) => jumpToExplorer({ skill })}
        onFilterAiTerm={(aiTerm) => jumpToExplorer({ aiTerm })}
        onFilterCompany={(companyKey) => jumpToExplorer({ companyKey })}
        cache={jobProofCache}
        onCacheProof={(key, proof) =>
          setJobProofCache((prev) => ({ ...prev, [key]: proof }))
        }
      />
    </div>
  );
};
