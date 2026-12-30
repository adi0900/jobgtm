import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
  XCircle,
  Code2,
} from "lucide-react";
import type { SampleJobItem } from "../lib/analyzer";
import { atsToId } from "../lib/compactIndex";

export interface LiveJobProof {
  live: boolean;
  httpStatus: number;
  latencyMs: number;
  verifiedAtEt: string;
  cached: boolean;
  ats: string;
  token: string;
  id: string;
  apiEndpoint: string;
  officialJobUrl: string;
  title: string | null;
  company: string;
  location: string | null;
  updatedAt: string | null;
  descriptionExcerpt: string | null;
  matchedAiSnippets: Array<{ term: string; snippet: string }>;
  rawSnippet: Record<string, unknown>;
  error?: string;
}

interface JobVerifyDrawerProps {
  job: SampleJobItem | null;
  onClose: () => void;
  onFilterSkill: (skill: string) => void;
  onFilterAiTerm: (term: string) => void;
  onFilterCompany: (companyKey: string) => void;
  cache: Record<string, LiveJobProof>;
  onCacheProof: (key: string, proof: LiveJobProof) => void;
}

function formatEtDate(iso: string | null | undefined): string {
  if (!iso) return "Recent";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

function compactEtTime(verifiedAtEt: string): string {
  const parts = verifiedAtEt.split(",");
  if (parts.length >= 3) {
    return parts.slice(2).join(",").trim();
  }
  return verifiedAtEt;
}

function highlightAiTerms(text: string, terms: string[]): React.ReactNode {
  if (!text || terms.length === 0) return text;
  const escaped = terms
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (escaped.length === 0) return text;
  const rx = new RegExp(`(\\b(?:${escaped.join("|")})\\b)`, "gi");
  const parts = text.split(rx);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="ai-mark">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const JobVerifyDrawer: React.FC<JobVerifyDrawerProps> = ({
  job,
  onClose,
  onFilterSkill,
  onFilterAiTerm,
  onFilterCompany,
  cache,
  onCacheProof,
}) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cacheKey = job ? `${atsToId(job.ats)}:${job.boardToken}:${job.id}` : "";
  const proof = cacheKey ? cache[cacheKey] || null : null;

  const runVerify = async (fresh = false) => {
    if (!job) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const atsId = atsToId(job.ats);
      const qs = new URLSearchParams({
        ats: atsId,
        token: job.boardToken,
        id: job.id,
        ...(fresh ? { fresh: "1" } : {}),
      });
      const res = await fetch(`/api/verify-job?${qs.toString()}`);
      const data = (await res.json()) as LiveJobProof & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || `HTTP ${res.status}`);
      } else {
        onCacheProof(cacheKey, data);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Live verify failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!job) return;
    if (!proof) {
      void runVerify(false);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.boardToken, job?.ats]);

  if (!job) return null;

  const highlightList = Array.from(
    new Set([
      ...(job.aiTerms || []),
      ...(proof?.matchedAiSnippets.map((s) => s.term) || []),
    ]),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/70 backdrop-blur-[2px] sm:items-stretch"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Live Job Verification Drawer"
    >
      <div
        className="flex h-[94dvh] w-full flex-col border-t border-[rgba(255,255,255,0.16)] bg-[#0D0F13] shadow-2xl sm:h-full sm:max-w-[580px] sm:border-l sm:border-t-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Live Verification Telemetry Banner */}
        <div className="flex items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.09)] bg-[#090B0E] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#F59E0B]" />
                <span className="truncate font-mono-tech text-[11px] uppercase tracking-[0.06em] text-[#F59E0B]">
                  PINGING OFFICIAL {job.ats.toUpperCase()} API...
                </span>
              </>
            ) : proof?.live ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                <span className="truncate font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] text-[#22C55E]">
                  LIVE VERIFIED · HTTP {proof.httpStatus} · {proof.latencyMs}ms · {compactEtTime(proof.verifiedAtEt)}
                </span>
              </>
            ) : proof && !proof.live ? (
              <>
                <XCircle className="h-4 w-4 shrink-0 text-[#FF4D2E]" />
                <span className="truncate font-mono-tech text-[11px] font-semibold uppercase tracking-[0.04em] text-[#FF4D2E]">
                  CLOSED ON ATS · HTTP {proof.httpStatus} · {compactEtTime(proof.verifiedAtEt)}
                </span>
              </>
            ) : (
              <span className="truncate font-mono-tech text-[11px] uppercase text-[#9A9EA6]">
                {errorMsg ? `VERIFY ERROR: ${errorMsg}` : "READY TO VERIFY LIVE"}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void runVerify(true)}
              disabled={loading}
              className="flex h-8 items-center gap-1 border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-2.5 font-mono-tech text-[10px] uppercase tracking-[0.06em] text-[#F4F4F0] hover:border-[rgba(255,255,255,0.35)] disabled:opacity-50"
              title="Re-ping official ATS API right now"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              Re-verify
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center border border-[rgba(255,255,255,0.12)] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.3)] hover:text-[#F4F4F0]"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Dossier Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Job Identity Header */}
          <div>
            <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.06em]">
              <button
                type="button"
                onClick={() => {
                  onFilterCompany(`${job.ats}:${job.boardToken}`);
                  onClose();
                }}
                className="border border-[rgba(255,255,255,0.2)] bg-[#14171D] px-2 py-0.5 text-[#F4F4F0] hover:border-[#F4F4F0]"
              >
                {job.company}
              </button>
              <span className="border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.1)] px-2 py-0.5 text-[#22C55E]">
                {job.ats}
              </span>
              <span className="text-[#9A9EA6]">ID {job.id}</span>
            </div>

            <h2 className="mt-2.5 font-display text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[#F4F4F0] sm:text-[25px]">
              {proof?.title || job.title}
            </h2>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-[12px] text-[#9A9EA6]">
              <span>{proof?.location || job.location}</span>
              <span>·</span>
              <span>{job.department}</span>
              <span>·</span>
              <span>Updated {formatEtDate(proof?.updatedAt || job.updatedAt)} ET</span>
            </div>
          </div>

          {/* 2-Button Proof & Official Apply Bar */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={proof?.officialJobUrl || job.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center gap-2 bg-[#F4F4F0] px-4 py-2.5 font-mono-tech text-[12px] font-semibold uppercase tracking-[0.05em] text-[#07080A] transition hover:bg-white"
            >
              Apply on Official Board
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={
                proof?.apiEndpoint ||
                (job.ats === "Greenhouse"
                  ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(job.boardToken)}/jobs/${encodeURIComponent(job.id)}`
                  : job.url)
              }
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center gap-2 border border-[rgba(255,255,255,0.22)] bg-[#14171D] px-4 py-2.5 font-mono-tech text-[11px] font-medium uppercase tracking-[0.05em] text-[#F4F4F0] transition hover:border-[#F4F4F0]"
            >
              <Code2 className="h-3.5 w-3.5" />
              Inspect Raw ATS API
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {/* Detected Classification & Signals Strip */}
          <div className="border border-[rgba(255,255,255,0.09)] bg-[#090B0E] p-3.5">
            <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
              CLASSIFICATION BREAKDOWN (CLICK ANY TAG TO FILTER EXPLORER)
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span className="border border-[rgba(255,255,255,0.16)] bg-[#14171D] px-2 py-1 font-mono-tech text-[11px] uppercase text-[#F4F4F0]">
                Seniority: {job.seniority.replace("_", " ")}
              </span>
              <span
                className={`border px-2 py-1 font-mono-tech text-[11px] uppercase ${
                  job.aiRequired
                    ? "border-[rgba(245,158,11,0.45)] bg-[rgba(245,158,11,0.12)] text-[#F59E0B]"
                    : "border-[rgba(255,255,255,0.12)] bg-[#14171D] text-[#9A9EA6]"
                }`}
              >
                {job.aiRequired ? "AI / LLM Mentioned" : "Zero AI Mention"}
              </span>
              {job.aiTerms.map((term) => (
                <button
                  key={`ai-${term}`}
                  type="button"
                  onClick={() => {
                    onFilterAiTerm(term);
                    onClose();
                  }}
                  className="border border-[rgba(245,158,11,0.4)] bg-[rgba(245,158,11,0.08)] px-2 py-1 font-mono-tech text-[11px] text-[#F59E0B] hover:bg-[rgba(245,158,11,0.2)]"
                >
                  AI: {term}
                </button>
              ))}
              {job.skills.slice(0, 8).map((skill) => (
                <button
                  key={`sk-${skill}`}
                  type="button"
                  onClick={() => {
                    onFilterSkill(skill);
                    onClose();
                  }}
                  className="border border-[rgba(255,255,255,0.12)] bg-[#14171D] px-2 py-1 font-mono-tech text-[11px] text-[#9A9EA6] hover:border-[rgba(255,255,255,0.35)] hover:text-[#F4F4F0]"
                >
                  {skill}
                </button>
              ))}
            </div>
          </div>

          {/* Verbatim AI Proof Snippets from Live Employer API */}
          {proof && proof.matchedAiSnippets.length > 0 && (
            <div className="border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.05)] p-3.5">
              <div className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#F59E0B]">
                VERBATIM AI / LLM MATCH CONTEXT (FROM LIVE EMPLOYER DESCRIPTION)
              </div>
              <div className="mt-2.5 space-y-2">
                {proof.matchedAiSnippets.slice(0, 4).map((item, idx) => (
                  <div
                    key={`${item.term}-${idx}`}
                    className="border-l-2 border-[#F59E0B] bg-[#090B0E] px-3 py-2 text-[13px] leading-relaxed text-[#D4D6DC]"
                  >
                    <span className="mr-2 font-mono-tech text-[10px] font-semibold uppercase text-[#F59E0B]">
                      [{item.term}]
                    </span>
                    {highlightAiTerms(item.snippet, [item.term])}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Employer Job Description Excerpt */}
          <div className="border border-[rgba(255,255,255,0.09)] bg-[#090B0E] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#9A9EA6]">
                LIVE EMPLOYER DESCRIPTION EXCERPT
              </span>
              {proof?.cached && (
                <span className="font-mono-tech text-[10px] text-[#5C616B]">
                  60s edge-cached
                </span>
              )}
            </div>
            {loading && !proof ? (
              <div className="mt-3 space-y-2">
                <div className="h-3 w-11/12 animate-pulse bg-[#14171D]" />
                <div className="h-3 w-10/12 animate-pulse bg-[#14171D]" />
                <div className="h-3 w-8/12 animate-pulse bg-[#14171D]" />
              </div>
            ) : proof?.descriptionExcerpt ? (
              <p className="mt-2.5 whitespace-pre-line text-[13.5px] leading-relaxed text-[#C9CCD3]">
                {highlightAiTerms(proof.descriptionExcerpt, highlightList)}
              </p>
            ) : (
              <p className="mt-2.5 text-[13px] text-[#9A9EA6]">
                {proof && !proof.live
                  ? "This posting returned HTTP 404 or closed on the employer's official ATS. JobGTM never hides stale roles."
                  : "Live description unavailable. Use the official board link above to inspect directly."}
              </p>
            )}
          </div>

          {/* Collapsible Raw Live ATS JSON Proof */}
          {proof && (
            <details className="border border-[rgba(255,255,255,0.09)] bg-[#090B0E] p-3.5">
              <summary className="cursor-pointer font-mono-tech text-[11px] uppercase tracking-[0.06em] text-[#9A9EA6] hover:text-[#F4F4F0]">
                View Live API Response Headers &amp; JSON Snippet
              </summary>
              <div className="mt-3 space-y-2 font-mono-tech text-[11px] text-[#9A9EA6]">
                <div className="break-all text-[#38BDF8]">
                  GET {proof.apiEndpoint}
                </div>
                <pre className="max-h-[220px] overflow-auto border border-[rgba(255,255,255,0.08)] bg-[#07080A] p-3 text-[11px] leading-relaxed text-[#D4D6DC]">
                  {JSON.stringify(
                    {
                      live: proof.live,
                      httpStatus: proof.httpStatus,
                      latencyMs: proof.latencyMs,
                      verifiedAtEt: proof.verifiedAtEt,
                      ats: proof.ats,
                      boardToken: proof.token,
                      jobId: proof.id,
                      ...proof.rawSnippet,
                    },
                    null,
                    2,
                  )}
                </pre>
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
};
