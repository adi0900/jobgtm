import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Radio,
  Search,
} from "lucide-react";
import type { AtsId, AtsPlatform } from "../lib/greenhouse";

export interface BoardDirectoryRow {
  token: string;
  company: string;
  ats: AtsPlatform;
  atsId: AtsId;
  count: number;
  aiPct: number;
  seniorPct: number;
  fresh7dCount: number;
  officialBoardUrl: string;
  key: string;
}

export interface LiveBoardProof {
  live: boolean;
  httpStatus: number;
  latencyMs: number;
  verifiedAtEt: string;
  cached: boolean;
  ats: AtsPlatform;
  token: string;
  company: string;
  apiEndpoint: string;
  officialBoardUrl: string;
  liveJobCount: number | null;
  snapshotJobCount: number;
  delta: number | null;
  error?: string;
}

interface BoardDirectoryProps {
  boards: BoardDirectoryRow[];
  totalBoardsCount: number;
  fetchedAtEt: string;
  boardCache: Record<string, LiveBoardProof>;
  onCacheBoardProof: (key: string, proof: LiveBoardProof) => void;
  onBrowseCompany: (companyKey: string) => void;
  onInspectCompany: (companyName: string) => void;
}

const PAGE_SIZE = 50;

export const BoardDirectory: React.FC<BoardDirectoryProps> = ({
  boards,
  totalBoardsCount,
  fetchedAtEt,
  boardCache,
  onCacheBoardProof,
  onBrowseCompany,
  onInspectCompany,
}) => {
  const [search, setSearch] = useState("");
  const [atsFilter, setAtsFilter] = useState<"ALL" | AtsPlatform>("ALL");
  const [sortBy, setSortBy] = useState<"jobs" | "aiPct" | "seniorPct" | "name">("jobs");
  const [page, setPage] = useState(1);
  const [pingingKey, setPingingKey] = useState<string | null>(null);

  const countsByAts = useMemo(() => {
    const map: Record<string, number> = {
      Greenhouse: 0,
      Ashby: 0,
      Recruitee: 0,
      Lever: 0,
      Pinpoint: 0,
      SmartRecruiters: 0,
    };
    for (const b of boards) map[b.ats] = (map[b.ats] || 0) + 1;
    return map;
  }, [boards]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return boards
      .filter((b) => {
        if (atsFilter !== "ALL" && b.ats !== atsFilter) return false;
        if (
          q &&
          !b.company.toLowerCase().includes(q) &&
          !b.token.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "aiPct") return b.aiPct - a.aiPct || b.count - a.count;
        if (sortBy === "seniorPct") return b.seniorPct - a.seniorPct || b.count - a.count;
        if (sortBy === "name") return a.company.localeCompare(b.company);
        return b.count - a.count;
      });
  }, [boards, search, atsFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  const handlePing = async (board: BoardDirectoryRow) => {
    setPingingKey(board.key);
    try {
      const qs = new URLSearchParams({ ats: board.atsId, token: board.token });
      const res = await fetch(`/api/verify-board?${qs.toString()}`);
      const data = (await res.json()) as LiveBoardProof;
      if (res.ok) {
        onCacheBoardProof(board.key, data);
      }
    } finally {
      setPingingKey(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
            03 // {totalBoardsCount.toLocaleString("en-US")} VERIFIED DIRECT-EMPLOYER ATS BOARDS (6 PLATFORMS)
          </div>
          <h2 className="mt-1 font-display text-[24px] font-semibold tracking-[-0.03em] text-[#F4F4F0] sm:text-[30px]">
            Live Employer Board Directory &amp; Real-Time API Audit
          </h2>
        </div>
        <div className="font-mono-tech text-[11.5px] text-[#9A9EA6]">
          Snapshot: {fetchedAtEt} · Showing{" "}
          {filtered.length === 0 ? 0 : startIdx + 1}-
          {Math.min(filtered.length, startIdx + PAGE_SIZE)} of{" "}
          {filtered.length.toLocaleString("en-US")} boards
        </div>
      </div>

      {/* Controls */}
      <div className="reticle-panel flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[11px]">
          {(
            [
              ["ALL", `All (${boards.length.toLocaleString("en-US")})`],
              ["Greenhouse", `Greenhouse (${countsByAts.Greenhouse.toLocaleString("en-US")})`],
              ["Ashby", `Ashby (${countsByAts.Ashby.toLocaleString("en-US")})`],
              ["Recruitee", `Recruitee (${countsByAts.Recruitee.toLocaleString("en-US")})`],
              ["Lever", `Lever (${countsByAts.Lever.toLocaleString("en-US")})`],
              ["Pinpoint", `Pinpoint (${countsByAts.Pinpoint.toLocaleString("en-US")})`],
              [
                "SmartRecruiters",
                `SmartRecruiters (${countsByAts.SmartRecruiters.toLocaleString("en-US")})`,
              ],
            ] as Array<["ALL" | AtsPlatform, string]>
          ).map(([ats, label]) => (
            <button
              key={ats}
              type="button"
              onClick={() => {
                setAtsFilter(ats);
                setPage(1);
              }}
              className={`min-h-[34px] border px-2.5 uppercase tracking-[0.04em] transition ${
                atsFilter === ats
                  ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                  : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C616B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={`Search ${totalBoardsCount.toLocaleString("en-US")} companies...`}
              className="h-9 w-full border border-[rgba(255,255,255,0.14)] bg-[#090B0E] pl-8 pr-3 text-[13px] text-[#F4F4F0] placeholder-[#5C616B] focus:border-[#F4F4F0] focus:outline-none"
            />
          </div>
          <select
            aria-label="Sort boards"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as typeof sortBy);
              setPage(1);
            }}
            className="h-9 border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-3 font-mono-tech text-[11px] text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
          >
            <option value="jobs">Sort: Open Roles</option>
            <option value="aiPct">Sort: AI Mention %</option>
            <option value="seniorPct">Sort: Senior+ %</option>
            <option value="name">Sort: Name A-Z</option>
          </select>
        </div>
      </div>

      {/* Directory Table */}
      <div className="reticle-panel overflow-hidden">
        <div className="hidden grid-cols-12 gap-3 bg-[#090B0E] px-4 py-2.5 font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B] md:grid">
          <div className="col-span-3">COMPANY / OFFICIAL BOARD</div>
          <div className="col-span-2">ATS PLATFORM</div>
          <div className="col-span-1 text-right">ROLES</div>
          <div className="col-span-1 text-right">AI %</div>
          <div className="col-span-1 text-right">SR+ %</div>
          <div className="col-span-4 text-right">ACTIONS &amp; LIVE API PROOF</div>
        </div>

        <div className="divide-y divide-[rgba(255,255,255,0.07)]">
          {pageRows.map((b) => {
            const proof = boardCache[b.key];
            const isPinging = pingingKey === b.key;

            return (
              <div
                key={b.key}
                className="grid grid-cols-1 gap-2 px-4 py-3 transition hover:bg-[#14171D] md:grid-cols-12 md:items-center md:gap-3"
              >
                <div className="min-w-0 md:col-span-3">
                  <button
                    type="button"
                    onClick={() => onInspectCompany(b.company)}
                    className="truncate text-left font-display text-[15px] font-semibold text-[#F4F4F0] hover:underline"
                  >
                    {b.company}
                  </button>
                  <div className="mt-0.5 truncate font-mono-tech text-[10.5px] text-[#5C616B]">
                    <a
                      href={b.officialBoardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:text-[#9A9EA6]"
                    >
                      {b.officialBoardUrl.replace(/^https?:\/\//, "")}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>

                <div className="md:col-span-2">
                  <span className="border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-2 py-0.5 font-mono-tech text-[10.5px] uppercase text-[#9A9EA6]">
                    {b.ats}
                  </span>
                </div>

                <div className="flex items-center gap-4 font-mono-tech text-[12px] md:col-span-3 md:grid md:grid-cols-3 md:gap-2">
                  <div className="md:text-right">
                    <span className="mr-1 text-[10px] text-[#5C616B] md:hidden">ROLES</span>
                    <span className="font-semibold text-[#F4F4F0]">
                      {b.count.toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="md:text-right">
                    <span className="mr-1 text-[10px] text-[#5C616B] md:hidden">AI</span>
                    <span className="text-[#F59E0B]">{b.aiPct.toFixed(1)}%</span>
                  </div>
                  <div className="md:text-right">
                    <span className="mr-1 text-[10px] text-[#5C616B] md:hidden">SR+</span>
                    <span className="text-[#D4D6DC]">{b.seniorPct.toFixed(1)}%</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 md:col-span-4 md:justify-end">
                  {proof && proof.live && (
                    <a
                      href={proof.apiEndpoint}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 border border-[rgba(34,197,94,0.45)] bg-[rgba(34,197,94,0.1)] px-2 py-1 font-mono-tech text-[10px] text-[#22C55E]"
                      title={`Verified at ${proof.verifiedAtEt}`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      HTTP {proof.httpStatus} · {proof.latencyMs}ms ·{" "}
                      {proof.liveJobCount?.toLocaleString("en-US")} LIVE
                      {proof.delta !== null && proof.delta !== 0
                        ? ` (${proof.delta > 0 ? `+${proof.delta}` : proof.delta})`
                        : ""}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePing(b)}
                    disabled={isPinging}
                    className="inline-flex min-h-[32px] items-center gap-1.5 border border-[rgba(255,255,255,0.2)] bg-[#090B0E] px-2.5 font-mono-tech text-[10.5px] uppercase text-[#F4F4F0] hover:border-[#22C55E] hover:text-[#22C55E] disabled:opacity-50"
                  >
                    {isPinging ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Radio className="h-3 w-3" />
                    )}
                    Ping Live API
                  </button>
                  <button
                    type="button"
                    onClick={() => onBrowseCompany(b.key)}
                    className="min-h-[32px] border border-[rgba(255,255,255,0.14)] bg-[#14171D] px-2.5 font-mono-tech text-[10.5px] uppercase text-[#D4D6DC] hover:border-[#F4F4F0] hover:text-[#F4F4F0]"
                  >
                    Browse Jobs
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pagination Bar */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3 font-mono-tech text-[11px] text-[#9A9EA6]">
            <span>
              Page {safePage} of {totalPages.toLocaleString("en-US")} ·{" "}
              {filtered.length.toLocaleString("en-US")} boards
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="flex h-8 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-3 text-[#F4F4F0] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="flex h-8 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-3 text-[#F4F4F0] disabled:opacity-35"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
