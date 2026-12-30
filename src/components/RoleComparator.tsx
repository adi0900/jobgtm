import React from "react";
import { ArrowLeftRight } from "lucide-react";
import type { RoleAnalysisResult } from "../lib/analyzer";
import { verdictColor } from "./MarketRadar";

interface RoleComparatorProps {
  leaderboard: RoleAnalysisResult[];
  roleAName: string;
  roleBName: string;
  onChangeA: (role: string) => void;
  onChangeB: (role: string) => void;
  onSwap: () => void;
  onExploreRole: (roleLabel: string) => void;
}

export const RoleComparator: React.FC<RoleComparatorProps> = ({
  leaderboard,
  roleAName,
  roleBName,
  onChangeA,
  onChangeB,
  onSwap,
  onExploreRole,
}) => {
  const roleA =
    leaderboard.find((r) => r.normalizedRole === roleAName) || leaderboard[0];
  const roleB =
    leaderboard.find((r) => r.normalizedRole === roleBName) ||
    leaderboard.find((r) => r.normalizedRole === "Frontend Engineer") ||
    leaderboard[1];

  if (!roleA || !roleB) return null;

  const sharedCompanies = roleA.topCompanies
    .filter((ca) =>
      roleB.topCompanies.some((cb) => cb.company === ca.company),
    )
    .map((ca) => {
      const cb = roleB.topCompanies.find((x) => x.company === ca.company)!;
      return { company: ca.company, aCount: ca.count, bCount: cb.count };
    });

  const rows: Array<{
    label: string;
    aVal: string;
    bVal: string;
    delta: string;
    aPct: number;
    bPct: number;
  }> = [
    {
      label: "LIVE OPEN ROLES",
      aVal: roleA.openRoles.toLocaleString("en-US"),
      bVal: roleB.openRoles.toLocaleString("en-US"),
      delta: `${roleA.openRoles - roleB.openRoles >= 0 ? "+" : ""}${(
        roleA.openRoles - roleB.openRoles
      ).toLocaleString("en-US")}`,
      aPct: Math.min(100, (roleA.openRoles / Math.max(1, roleA.openRoles, roleB.openRoles)) * 100),
      bPct: Math.min(100, (roleB.openRoles / Math.max(1, roleA.openRoles, roleB.openRoles)) * 100),
    },
    {
      label: "DEMAND INDEX (0-100)",
      aVal: String(roleA.demandScore),
      bVal: String(roleB.demandScore),
      delta: `${roleA.demandScore - roleB.demandScore >= 0 ? "+" : ""}${
        roleA.demandScore - roleB.demandScore
      } pts`,
      aPct: roleA.demandScore,
      bPct: roleB.demandScore,
    },
    {
      label: "AI / LLM MENTION RATE",
      aVal: `${roleA.aiRequiredPct.toFixed(1)}%`,
      bVal: `${roleB.aiRequiredPct.toFixed(1)}%`,
      delta: `${roleA.aiRequiredPct - roleB.aiRequiredPct >= 0 ? "+" : ""}${(
        roleA.aiRequiredPct - roleB.aiRequiredPct
      ).toFixed(1)} pp`,
      aPct: roleA.aiRequiredPct,
      bPct: roleB.aiRequiredPct,
    },
    {
      label: "SENIOR+ SQUEEZE",
      aVal: `${roleA.seniorPlusPct.toFixed(1)}%`,
      bVal: `${roleB.seniorPlusPct.toFixed(1)}%`,
      delta: `${roleA.seniorPlusPct - roleB.seniorPlusPct >= 0 ? "+" : ""}${(
        roleA.seniorPlusPct - roleB.seniorPlusPct
      ).toFixed(1)} pp`,
      aPct: roleA.seniorPlusPct,
      bPct: roleB.seniorPlusPct,
    },
    {
      label: "7-DAY FRESHNESS",
      aVal: `${roleA.fresh7dPct.toFixed(1)}%`,
      bVal: `${roleB.fresh7dPct.toFixed(1)}%`,
      delta: `${roleA.fresh7dPct - roleB.fresh7dPct >= 0 ? "+" : ""}${(
        roleA.fresh7dPct - roleB.fresh7dPct
      ).toFixed(1)} pp`,
      aPct: roleA.fresh7dPct,
      bPct: roleB.fresh7dPct,
    },
  ];

  return (
    <section className="space-y-4">
      <div>
        <div className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
          04 // HEAD-TO-HEAD ROLE COMPARATOR
        </div>
        <h2 className="mt-1 font-display text-[24px] font-semibold tracking-[-0.03em] text-[#F4F4F0] sm:text-[30px]">
          Compare Live Market Demand Side by Side
        </h2>
      </div>

      {/* Role Pickers */}
      <div className="reticle-panel grid grid-cols-1 items-center gap-3 p-4 md:grid-cols-11">
        <div className="md:col-span-5">
          <label className="block font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
            ROLE A
          </label>
          <select
            value={roleA.normalizedRole}
            onChange={(e) => onChangeA(e.target.value)}
            className="mt-1.5 h-11 w-full border border-[rgba(255,255,255,0.2)] bg-[#090B0E] px-3 font-display text-[15px] font-semibold text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
          >
            {leaderboard.map((r) => (
              <option key={r.normalizedRole} value={r.normalizedRole}>
                {r.normalizedRole} ({r.openRoles.toLocaleString("en-US")} roles)
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-center md:col-span-1">
          <button
            type="button"
            onClick={onSwap}
            className="flex h-10 w-10 items-center justify-center border border-[rgba(255,255,255,0.2)] bg-[#14171D] text-[#F4F4F0] hover:border-[#F4F4F0]"
            aria-label="Swap roles"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>
        </div>

        <div className="md:col-span-5">
          <label className="block font-mono-tech text-[10px] uppercase tracking-[0.08em] text-[#5C616B]">
            ROLE B
          </label>
          <select
            value={roleB.normalizedRole}
            onChange={(e) => onChangeB(e.target.value)}
            className="mt-1.5 h-11 w-full border border-[rgba(255,255,255,0.2)] bg-[#090B0E] px-3 font-display text-[15px] font-semibold text-[#F4F4F0] focus:border-[#F4F4F0] focus:outline-none"
          >
            {leaderboard.map((r) => (
              <option key={r.normalizedRole} value={r.normalizedRole}>
                {r.normalizedRole} ({r.openRoles.toLocaleString("en-US")} roles)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Verdict Banners */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {[roleA, roleB].map((r) => (
          <div key={r.normalizedRole} className="reticle-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[20px] font-semibold text-[#F4F4F0]">
                {r.normalizedRole}
              </span>
              <span
                className="border px-2 py-0.5 font-mono-tech text-[11px] font-semibold uppercase"
                style={{
                  color: verdictColor(r.verdict),
                  borderColor: verdictColor(r.verdict),
                }}
              >
                {r.verdictLabel}
              </span>
            </div>
            <p className="mt-2 text-[13.5px] text-[#9A9EA6]">{r.verdictSummary}</p>
            <button
              type="button"
              onClick={() => onExploreRole(r.normalizedRole)}
              className="mt-3 border border-[rgba(255,255,255,0.18)] bg-[#14171D] px-3 py-1.5 font-mono-tech text-[11px] uppercase text-[#F4F4F0] hover:border-[#F4F4F0]"
            >
              Inspect All {r.openRoles.toLocaleString("en-US")} Live Roles ↗
            </button>
          </div>
        ))}
      </div>

      {/* Head-to-Head Metric Bars */}
      <div className="reticle-panel divide-y divide-[rgba(255,255,255,0.08)]">
        {rows.map((m) => (
          <div key={m.label} className="grid grid-cols-1 gap-2 p-4 md:grid-cols-12 md:items-center">
            <div className="font-mono-tech text-[11px] uppercase tracking-[0.06em] text-[#9A9EA6] md:col-span-3">
              {m.label}
            </div>
            <div className="space-y-1.5 md:col-span-7">
              <div className="flex items-center gap-3">
                <span className="w-16 font-mono-tech text-[12px] font-semibold text-[#F4F4F0]">
                  {m.aVal}
                </span>
                <div className="h-2 flex-1 bg-[#14171D]">
                  <div
                    className="h-full bg-[#F4F4F0]"
                    style={{ width: `${Math.max(2, m.aPct)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-16 font-mono-tech text-[12px] font-semibold text-[#9A9EA6]">
                  {m.bVal}
                </span>
                <div className="h-2 flex-1 bg-[#14171D]">
                  <div
                    className="h-full bg-[#5C616B]"
                    style={{ width: `${Math.max(2, m.bPct)}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="font-mono-tech text-[11.5px] text-[#38BDF8] md:col-span-2 md:text-right">
              Δ {m.delta}
            </div>
          </div>
        ))}
      </div>

      {sharedCompanies.length > 0 && (
        <div className="reticle-panel p-4">
          <div className="font-mono-tech text-[10.5px] uppercase tracking-[0.08em] text-[#9A9EA6]">
            SHARED TOP HIRING COMPANIES
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {sharedCompanies.map((sc) => (
              <div
                key={sc.company}
                className="border border-[rgba(255,255,255,0.14)] bg-[#090B0E] px-3 py-1.5 font-mono-tech text-[11px] text-[#F4F4F0]"
              >
                {sc.company}:{" "}
                <span className="text-[#22C55E]">{sc.aCount}</span> vs{" "}
                <span className="text-[#F59E0B]">{sc.bCount}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
