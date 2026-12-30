import React, { useMemo } from "react";
import { ChevronLeft, ChevronRight, Search, ShieldCheck, X } from "lucide-react";
import {
  DEFAULT_EXPLORER_FILTERS,
  queryExplorerJobs,
  type ExplorerFilters,
  type HydratedCompactIndex,
} from "../lib/compactIndex";
import type { SampleJobItem } from "../lib/analyzer";
import type { AtsPlatform } from "../lib/greenhouse";

interface JobExplorerProps {
  compactIndex: HydratedCompactIndex | null;
  loadingIndex: boolean;
  totalJobsCount: number;
  totalBoardsCount: number;
  filters: ExplorerFilters;
  onChangeFilters: (next: Partial<ExplorerFilters>) => void;
  onResetFilters: () => void;
  onSelectJob: (job: SampleJobItem) => void;
}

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

export const JobExplorer: React.FC<JobExplorerProps> = ({
  compactIndex,
  loadingIndex,
  totalJobsCount,
  totalBoardsCount,
  filters,
  onChangeFilters,
  onResetFilters,
  onSelectJob,
}) => {
  const result = useMemo(() => {
    if (!compactIndex) return { total: 0, indices: [], pageJobs: [] };
    return queryExplorerJobs(compactIndex, filters);
  }, [compactIndex, filters]);

  const totalPages = Math.max(1, Math.ceil(result.total / filters.pageSize));
  const safePage = Math.min(filters.page, totalPages);
  const startRow = result.total === 0 ? 0 : (safePage - 1) * filters.pageSize + 1;
  const endRow = Math.min(result.total, safePage * filters.pageSize);

  const activeCompanyName = useMemo(() => {
    if (!filters.companyKey || !compactIndex) return null;
    return compactIndex.boardByKey.get(filters.companyKey)?.company || filters.companyKey;
  }, [filters.companyKey, compactIndex]);

  const hasActiveFilters =
    Boolean(filters.q) ||
    Boolean(filters.roleId) ||
    Boolean(filters.companyKey) ||
    filters.ats !== "ALL" ||
    filters.seniority !== "ALL" ||
    filters.aiMode !== "ALL" ||
    filters.freshness !== "ALL" ||
    filters.remoteOnly ||
    Boolean(filters.locationQuery) ||
    Boolean(filters.skill) ||
    Boolean(filters.aiTerm);

  return (
    <section className="space-y-4">
      {/* Header & Live Match Counter */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
            02 // FULL LIVE JOB EXPLORER (6 OFFICIAL ATS APIs)
          </div>
          <h2 className="mt-1 font-display text-[24px] font-semibold tracking-[-0.03em] text-[#F4F4F0] sm:text-[30px]">
            {loadingIndex && !compactIndex
              ? `Hydrating ${totalJobsCount.toLocaleString("en-US")} live roles...`
              : `${result.total.toLocaleString("en-US")} verified live roles`}
          </h2>
        </div>
        <div className="font-mono-tech text-[12px] text-[#9A9EA6]">
          Showing {startRow.toLocaleString("en-US")}-{endRow.toLocaleString("en-US")} of{" "}
          {result.total.toLocaleString("en-US")} · Click any row to live-verify ATS
        </div>
      </div>

      {/* Filter Bar */}
      <div className="reticle-panel space-y-3 p-4">
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
          {/* Free text search */}
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C616B]" />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => onChangeFilters({ q: e.target.value, page: 1 })}
              placeholder="Filter by title, company, department, or city..."
              className="h-10 w-full border border-[rgba(255,255,255,0.14)] bg-[#090B0E] pl-9 pr-8 text-[14px] text-[#F4F4F0] placeholder-[#5C616B] focus:border-[#F4F4F0] focus:outline-none"
            />
            {filters.q && (
              <button
                type="button"
                onClick={() => onChangeFilters({ q: "", page: 1 })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9A9EA6] hover:text-[#F4F4F0]"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Company Selector */}
          <div className="lg:col-span-3">
            <select
              aria-label="Filter by company"
              value={filters.companyKey || ""}
              onChange={(e) =>
                onChangeFilters({ companyKey: e.target.value || null, page: 1 })
              }
              className="h-10 w-full border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-3 font-mono-tech text-[12px] text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
            >
              <option value="">All {totalBoardsCount.toLocaleString("en-US")} Companies (Top 250)</option>
              {compactIndex &&
                [...compactIndex.boards]
                  .sort((a, b) => b.count - a.count)
                  .slice(0, 250)
                  .map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.company} ({b.count.toLocaleString("en-US")} · {b.ats})
                    </option>
                  ))}
            </select>
          </div>

          {/* Sort */}
          <div className="lg:col-span-2">
            <select
              aria-label="Sort jobs"
              value={filters.sort}
              onChange={(e) =>
                onChangeFilters({
                  sort: e.target.value as ExplorerFilters["sort"],
                  page: 1,
                })
              }
              className="h-10 w-full border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-3 font-mono-tech text-[12px] text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
            >
              <option value="newest">Sort: Newest ET</option>
              <option value="company">Sort: Company A-Z</option>
              <option value="title">Sort: Title A-Z</option>
            </select>
          </div>

          {/* Page Size */}
          <div className="lg:col-span-2">
            <select
              aria-label="Rows per page"
              value={filters.pageSize}
              onChange={(e) =>
                onChangeFilters({ pageSize: Number(e.target.value), page: 1 })
              }
              className="h-10 w-full border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-3 font-mono-tech text-[12px] text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>

        {/* Facet Pill Rows */}
        <div className="flex flex-wrap items-center gap-2 pt-1 font-mono-tech text-[11px]">
          {/* ATS Facet */}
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
              onClick={() => onChangeFilters({ ats, page: 1 })}
              className={`min-h-[32px] border px-2.5 uppercase tracking-[0.04em] transition ${
                filters.ats === ats
                  ? "border-[#F4F4F0] bg-[#F4F4F0] text-[#07080A] font-semibold"
                  : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              }`}
            >
              {ats === "ALL" ? "All 6 ATS" : ats}
            </button>
          ))}

          <span className="hidden text-[#5C616B] sm:inline">|</span>

          {/* AI Mention Facet */}
          {(
            [
              ["ALL", "AI: Any"],
              ["AI_ONLY", "AI Mentioned"],
              ["ZERO_AI", "Zero AI"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onChangeFilters({ aiMode: val, page: 1 })}
              className={`min-h-[32px] border px-2.5 uppercase tracking-[0.04em] transition ${
                filters.aiMode === val
                  ? "border-[#F59E0B] bg-[rgba(245,158,11,0.16)] text-[#F59E0B] font-semibold"
                  : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="hidden text-[#5C616B] sm:inline">|</span>

          {/* Seniority Facet */}
          {(
            [
              ["ALL", "All Levels"],
              ["senior_plus", "Senior+"],
              ["mid", "Mid"],
              ["junior", "Junior / Intern"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onChangeFilters({ seniority: val, page: 1 })}
              className={`min-h-[32px] border px-2.5 uppercase tracking-[0.04em] transition ${
                filters.seniority === val
                  ? "border-[#F4F4F0] bg-[#14171D] text-[#F4F4F0] font-semibold"
                  : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="hidden text-[#5C616B] sm:inline">|</span>

          {/* Freshness & Remote */}
          {(
            [
              ["ALL", "Any Date"],
              ["7d", "7d Fresh"],
              ["30d", "30d Fresh"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onChangeFilters({ freshness: val, page: 1 })}
              className={`min-h-[32px] border px-2.5 uppercase tracking-[0.04em] transition ${
                filters.freshness === val
                  ? "border-[#22C55E] bg-[rgba(34,197,94,0.12)] text-[#22C55E] font-semibold"
                  : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              }`}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() =>
              onChangeFilters({ remoteOnly: !filters.remoteOnly, page: 1 })
            }
            className={`min-h-[32px] border px-2.5 uppercase tracking-[0.04em] transition ${
              filters.remoteOnly
                ? "border-[#38BDF8] bg-[rgba(56,189,248,0.14)] text-[#38BDF8] font-semibold"
                : "border-[rgba(255,255,255,0.12)] bg-[#090B0E] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
            }`}
          >
            Remote Only
          </button>
        </div>

        {/* Active Contextual Filter Chips */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[rgba(255,255,255,0.08)] pt-2.5 font-mono-tech text-[11px]">
            <span className="text-[#5C616B]">ACTIVE FILTERS:</span>
            {filters.roleId && (
              <button
                type="button"
                onClick={() => onChangeFilters({ roleId: null, page: 1 })}
                className="flex items-center gap-1 border border-[#F4F4F0] bg-[#14171D] px-2 py-0.5 text-[#F4F4F0]"
              >
                Role: {filters.roleId} <X className="h-3 w-3" />
              </button>
            )}
            {activeCompanyName && (
              <button
                type="button"
                onClick={() => onChangeFilters({ companyKey: null, page: 1 })}
                className="flex items-center gap-1 border border-[#22C55E] bg-[rgba(34,197,94,0.1)] px-2 py-0.5 text-[#22C55E]"
              >
                Company: {activeCompanyName} <X className="h-3 w-3" />
              </button>
            )}
            {filters.skill && (
              <button
                type="button"
                onClick={() => onChangeFilters({ skill: null, page: 1 })}
                className="flex items-center gap-1 border border-[#38BDF8] bg-[rgba(56,189,248,0.1)] px-2 py-0.5 text-[#38BDF8]"
              >
                Skill: {filters.skill} <X className="h-3 w-3" />
              </button>
            )}
            {filters.aiTerm && (
              <button
                type="button"
                onClick={() => onChangeFilters({ aiTerm: null, page: 1 })}
                className="flex items-center gap-1 border border-[#F59E0B] bg-[rgba(245,158,11,0.1)] px-2 py-0.5 text-[#F59E0B]"
              >
                AI Term: {filters.aiTerm} <X className="h-3 w-3" />
              </button>
            )}
            {filters.locationQuery && (
              <button
                type="button"
                onClick={() => onChangeFilters({ locationQuery: null, page: 1 })}
                className="flex items-center gap-1 border border-[#38BDF8] bg-[rgba(56,189,248,0.1)] px-2 py-0.5 text-[#38BDF8]"
              >
                Location: {filters.locationQuery} <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={onResetFilters}
              className="ml-auto text-[#FF4D2E] underline hover:text-[#ff735b]"
            >
              Clear all filters
            </button>
          </div>
        )}
      </div>

      {/* Results Ledger */}
      <div className="reticle-panel overflow-hidden">
        {result.pageJobs.length === 0 ? (
          <div className="p-10 text-center">
            <div className="font-display text-[18px] font-semibold text-[#F4F4F0]">
              {loadingIndex && !compactIndex
                ? `Indexing ${totalJobsCount.toLocaleString("en-US")} live roles...`
                : "0 matching roles for this filter combination"}
            </div>
            {compactIndex && (
              <button
                type="button"
                onClick={() => onChangeFilters({ ...DEFAULT_EXPLORER_FILTERS })}
                className="mt-4 border border-[rgba(255,255,255,0.24)] bg-[#14171D] px-4 py-2 font-mono-tech text-[11px] uppercase text-[#F4F4F0] hover:border-[#F4F4F0]"
              >
                Reset to all {totalJobsCount.toLocaleString("en-US")} jobs
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(255,255,255,0.07)]">
            {/* Desktop table header */}
            <div className="hidden grid-cols-12 gap-3 bg-[#090B0E] px-4 py-2.5 font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B] md:grid">
              <div className="col-span-5">ROLE TITLE</div>
              <div className="col-span-2">COMPANY / ATS</div>
              <div className="col-span-2">LOCATION</div>
              <div className="col-span-2">SIGNALS</div>
              <div className="col-span-1 text-right">PROOF</div>
            </div>

            {result.pageJobs.map((job) => (
              <button
                key={`${job.ats}:${job.boardToken}:${job.id}`}
                type="button"
                onClick={() => onSelectJob(job)}
                className="grid w-full grid-cols-1 gap-1.5 px-4 py-3 text-left transition hover:bg-[#14171D] md:grid-cols-12 md:items-center md:gap-3"
              >
                <div className="min-w-0 md:col-span-5">
                  <div className="truncate text-[14px] font-medium text-[#F4F4F0]">
                    {job.title}
                  </div>
                  <div className="mt-0.5 truncate font-mono-tech text-[11px] text-[#5C616B]">
                    {job.department} · Updated {formatShortEt(job.updatedAt)} ET
                  </div>
                </div>
                <div className="flex items-center gap-2 md:col-span-2 md:flex-col md:items-start md:gap-0.5">
                  <span className="truncate text-[13px] font-medium text-[#D4D6DC]">
                    {job.company}
                  </span>
                  <span className="font-mono-tech text-[10px] uppercase text-[#9A9EA6]">
                    {job.ats}
                  </span>
                </div>
                <div className="truncate font-mono-tech text-[11.5px] text-[#9A9EA6] md:col-span-2">
                  {job.location}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 md:col-span-2">
                  {job.aiRequired && (
                    <span className="border border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.1)] px-1.5 py-0.5 font-mono-tech text-[10px] uppercase text-[#F59E0B]">
                      AI
                    </span>
                  )}
                  <span className="border border-[rgba(255,255,255,0.12)] bg-[#090B0E] px-1.5 py-0.5 font-mono-tech text-[10px] uppercase text-[#9A9EA6]">
                    {job.seniority === "staff_lead"
                      ? "Staff+"
                      : job.seniority === "unspecified"
                        ? "Open"
                        : job.seniority}
                  </span>
                </div>
                <div className="flex items-center justify-end md:col-span-1">
                  <span className="inline-flex items-center gap-1 border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.08)] px-2 py-1 font-mono-tech text-[10px] uppercase text-[#22C55E]">
                    <ShieldCheck className="h-3 w-3" />
                    Verify
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Pagination Controls */}
        {result.total > filters.pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3 font-mono-tech text-[11px] text-[#9A9EA6]">
            <span>
              Page {safePage} of {totalPages.toLocaleString("en-US")}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => onChangeFilters({ page: Math.max(1, safePage - 1) })}
                className="flex h-8 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-3 text-[#F4F4F0] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() =>
                  onChangeFilters({ page: Math.min(totalPages, safePage + 1) })
                }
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
