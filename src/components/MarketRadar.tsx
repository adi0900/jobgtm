import React, { useMemo, useState } from "react";
import type { RoleAnalysisResult, VerdictCode } from "../lib/analyzer";

interface MarketRadarProps {
  leaderboard: RoleAnalysisResult[];
  activeRoleLabel: string;
  isGlobalMode?: boolean;
  onSelectRole: (roleLabel: string) => void;
}

export function verdictColor(verdict: VerdictCode): string {
  switch (verdict) {
    case "GLOBAL_MARKET":
    case "HIRING":
    case "COMPANY_BOARD":
      return "#22C55E";
    case "AI-SHIFTED":
    case "SKILL_SIGNAL":
      return "#F59E0B";
    case "COOKED":
      return "#FF4D2E";
    case "SAFE_PHYSICAL":
    case "LOCATION_SLICE":
      return "#38BDF8";
    default:
      return "#9A9EA6";
  }
}

const SHORT_LABELS: Record<string, string> = {
  "Software Engineer": "SWE",
  "AI / ML Engineer": "AI/ML",
  "Account Executive / Sales": "Sales",
  "Product Manager": "PM",
  "DevOps / SRE": "DevOps",
  "Security Engineer": "SecOps",
  "Data Scientist": "Data Sci",
  "Marketing Manager": "Mktg",
  "Backend Engineer": "Backend",
  "Product Designer": "Prod Des",
  "Data Analyst": "Data An",
  "Customer Support": "Support",
  "Junior Software Engineer": "Jr SWE",
  "Recruiter / Talent": "Recruit",
  "Frontend Engineer": "Frontend",
  "QA / Test Engineer": "QA",
  "Copywriter / Content Writer": "Copy",
  "UX Researcher": "UX Res",
  "Motion / Video Editor": "Video",
  Plumber: "Plumber",
};

export const MarketRadar: React.FC<MarketRadarProps> = ({
  leaderboard,
  activeRoleLabel,
  isGlobalMode = false,
  onSelectRole,
}) => {
  const [hovered, setHovered] = useState<RoleAnalysisResult | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; ai: number; demand: number } | null>(
    null,
  );

  // SVG coordinate system
  const W = 720;
  const H = 372;
  const PAD_L = 52;
  const PAD_R = 34;
  const PAD_T = 44;
  const PAD_B = 42;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const nodes = useMemo(() => {
    const maxRoles = Math.max(1, ...leaderboard.map((r) => r.openRoles));
    return leaderboard.map((row) => {
      const cx = PAD_L + (Math.min(100, Math.max(0, row.aiRequiredPct)) / 100) * plotW;
      const cy = PAD_T + (1 - Math.min(100, Math.max(0, row.demandScore)) / 100) * plotH;
      const r = Math.max(6.5, Math.min(28, 6 + Math.sqrt(row.openRoles / maxRoles) * 24));
      return { row, cx, cy, r, color: verdictColor(row.verdict) };
    });
  }, [leaderboard, plotW, plotH]);

  const activeNode = isGlobalMode
    ? undefined
    : nodes.find(
        (n) => n.row.normalizedRole.toLowerCase() === activeRoleLabel.toLowerCase(),
      );

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    if (sx < PAD_L || sx > W - PAD_R || sy < PAD_T || sy > H - PAD_B) {
      setCursor(null);
      return;
    }
    const ai = Math.round(((sx - PAD_L) / plotW) * 1000) / 10;
    const demand = Math.round((1 - (sy - PAD_T) / plotH) * 100);
    setCursor({ x: sx, y: sy, ai, demand });
  };

  return (
    <div className="reticle-panel flex flex-col overflow-hidden bg-[#090B0E]">
      {/* Radar header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.09)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.08em] text-[#9A9EA6]">
            01 // 2D MARKET REALITY RADAR
          </span>
          <span className="hidden text-[11px] text-[#5C616B] sm:inline">
            · {isGlobalMode ? "CLICK ANY ROLE NODE TO INSPECT ↵" : "Click any bubble to inspect"}
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono-tech text-[10px] uppercase tracking-[0.06em] text-[#9A9EA6]">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
            Hiring
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
            AI-Shifted
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#FF4D2E]" />
            Cooked
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
            Safe
          </span>
        </div>
      </div>

      {/* Interactive SVG Field */}
      <div className="relative w-full select-none">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-[270px] w-full sm:h-[360px]"
          role="img"
          aria-label="Interactive 2D Market Reality Radar plotting Demand Index versus AI Mention Rate"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setCursor(null);
            setHovered(null);
          }}
        >
          {/* Grid lines */}
          {[0, 25, 50, 75, 100].map((v) => {
            const x = PAD_L + (v / 100) * plotW;
            const y = PAD_T + (1 - v / 100) * plotH;
            return (
              <g key={v}>
                <line
                  x1={x}
                  y1={PAD_T}
                  x2={x}
                  y2={H - PAD_B}
                  stroke={v === 50 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.06)"}
                  strokeDasharray={v === 50 ? "3 3" : undefined}
                />
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={W - PAD_R}
                  y2={y}
                  stroke={v === 50 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.06)"}
                  strokeDasharray={v === 50 ? "3 3" : undefined}
                />
                <text
                  x={x}
                  y={H - PAD_B + 16}
                  textAnchor="middle"
                  fill="#5C616B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {v}%
                </text>
                <text
                  x={PAD_L - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#5C616B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {v}
                </text>
              </g>
            );
          })}

          {/* Axis titles */}
          <text
            x={PAD_L + plotW / 2}
            y={H - 8}
            textAnchor="middle"
            fill="#9A9EA6"
            fontSize="10"
            letterSpacing="0.08em"
            fontFamily="JetBrains Mono, monospace"
          >
            AI / LLM MENTION RATE (0% TO 100%)
          </text>
          <text
            x={14}
            y={PAD_T + plotH / 2}
            textAnchor="middle"
            fill="#9A9EA6"
            fontSize="10"
            letterSpacing="0.08em"
            fontFamily="JetBrains Mono, monospace"
            transform={`rotate(-90 14 ${PAD_T + plotH / 2})`}
          >
            DEMAND INDEX
          </text>

          {/* Quadrant Watermarks */}
          <text
            x={PAD_L + 10}
            y={PAD_T + 16}
            fill="rgba(255,255,255,0.22)"
            fontSize="9.5"
            letterSpacing="0.1em"
            fontFamily="JetBrains Mono, monospace"
          >
            SAFE DEMAND
          </text>
          <text
            x={PAD_L + plotW * 0.52}
            y={PAD_T + 16}
            textAnchor="start"
            fill="rgba(34,197,94,0.38)"
            fontSize="9.5"
            letterSpacing="0.1em"
            fontFamily="JetBrains Mono, monospace"
          >
            AI-SURGING
          </text>
          <text
            x={PAD_L + 10}
            y={H - PAD_B - 8}
            fill="rgba(255,255,255,0.22)"
            fontSize="9.5"
            letterSpacing="0.1em"
            fontFamily="JetBrains Mono, monospace"
          >
            OFF-RADAR / CONTRACTING
          </text>
          <text
            x={W - PAD_R - 10}
            y={H - PAD_B - 8}
            textAnchor="end"
            fill="rgba(255,77,46,0.45)"
            fontSize="9.5"
            letterSpacing="0.1em"
            fontFamily="JetBrains Mono, monospace"
          >
            AI-SQUEEZED / COOKED
          </text>

          {/* MINOIC live cursor crosshairs */}
          {cursor && (
            <g pointerEvents="none">
              <line
                x1={cursor.x}
                y1={PAD_T}
                x2={cursor.x}
                y2={H - PAD_B}
                stroke="rgba(244,244,240,0.28)"
                strokeDasharray="2 3"
              />
              <line
                x1={PAD_L}
                y1={cursor.y}
                x2={W - PAD_R}
                y2={cursor.y}
                stroke="rgba(244,244,240,0.28)"
                strokeDasharray="2 3"
              />
              <rect
                x={Math.min(W - PAD_R - 64, Math.max(PAD_L, cursor.x - 32))}
                y={H - PAD_B + 4}
                width="64"
                height="16"
                rx="2"
                fill="#14171D"
                stroke="rgba(255,255,255,0.28)"
              />
              <text
                x={Math.min(W - PAD_R - 32, Math.max(PAD_L + 32, cursor.x))}
                y={H - PAD_B + 15}
                textAnchor="middle"
                fill="#F4F4F0"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                AI {cursor.ai.toFixed(0)}%
              </text>
              <rect
                x={PAD_L - 44}
                y={Math.min(H - PAD_B - 16, Math.max(PAD_T, cursor.y - 8))}
                width="40"
                height="16"
                rx="2"
                fill="#14171D"
                stroke="rgba(255,255,255,0.28)"
              />
              <text
                x={PAD_L - 24}
                y={Math.min(H - PAD_B - 5, Math.max(PAD_T + 11, cursor.y + 3))}
                textAnchor="middle"
                fill="#F4F4F0"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {cursor.demand}
              </text>
            </g>
          )}

          {/* Role Bubbles */}
          {nodes.map(({ row, cx, cy, r, color }) => {
            const isSelected =
              activeNode?.row.normalizedRole === row.normalizedRole;
            const isHover = hovered?.normalizedRole === row.normalizedRole;
            const short = SHORT_LABELS[row.normalizedRole] || row.normalizedRole.slice(0, 8);
            const isLandmark =
              row.normalizedRole === "AI / ML Engineer" ||
              row.normalizedRole === "Software Engineer" ||
              row.normalizedRole === "Frontend Engineer" ||
              row.normalizedRole === "Plumber";
            const showLabel = isSelected || isHover || isLandmark;
            const labelY =
              row.normalizedRole === "Software Engineer"
                ? cy - r - 8
                : row.normalizedRole === "Frontend Engineer"
                  ? cy + r + 16
                  : cy - r - 7;
            const labelX =
              row.normalizedRole === "Plumber"
                ? cx + r + 8
                : row.normalizedRole === "AI / ML Engineer"
                  ? cx
                  : cx;
            const labelAnchor = row.normalizedRole === "Plumber" ? "start" : "middle";
            const labelBaselineY = row.normalizedRole === "Plumber" ? cy + 3 : labelY;

            return (
              <g
                key={row.normalizedRole}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(row)}
                onMouseLeave={() => setHovered((prev) => (prev?.normalizedRole === row.normalizedRole ? null : prev))}
                onClick={() => onSelectRole(row.normalizedRole)}
                role="button"
                tabIndex={0}
                aria-label={`${row.normalizedRole}: ${row.openRoles} roles, ${row.aiRequiredPct}% AI, Demand ${row.demandScore}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectRole(row.normalizedRole);
                  }
                }}
              >
                {/* Reticle lock around active or hovered node */}
                {(isSelected || isHover) && (
                  <g stroke="#F4F4F0" strokeWidth="1" opacity={isSelected ? 0.95 : 0.7}>
                    <path d={`M ${cx - r - 6} ${cy - r - 2} L ${cx - r - 6} ${cy - r - 6} L ${cx - r - 2} ${cy - r - 6}`} fill="none" />
                    <path d={`M ${cx + r + 2} ${cy - r - 6} L ${cx + r + 6} ${cy - r - 6} L ${cx + r + 6} ${cy - r - 2}`} fill="none" />
                    <path d={`M ${cx - r - 6} ${cy + r + 2} L ${cx - r - 6} ${cy + r + 6} L ${cx - r - 2} ${cy + r + 6}`} fill="none" />
                    <path d={`M ${cx + r + 2} ${cy + r + 6} L ${cx + r + 6} ${cy + r + 6} L ${cx + r + 6} ${cy + r + 2}`} fill="none" />
                  </g>
                )}

                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={color}
                  fillOpacity={isSelected ? 0.42 : isHover ? 0.34 : 0.16}
                  stroke={isSelected || isHover ? "#F4F4F0" : color}
                  strokeWidth={isSelected ? 2 : 1.4}
                />
                <circle cx={cx} cy={cy} r={2.2} fill={color} />

                {showLabel && (
                  <g pointerEvents="none">
                    <text
                      x={labelX}
                      y={labelBaselineY}
                      textAnchor={labelAnchor}
                      fill="#090B0E"
                      stroke="#090B0E"
                      strokeWidth="4"
                      strokeLinejoin="round"
                      fontSize={isSelected || isHover ? "10.5" : "9.5"}
                      fontWeight={isSelected ? "600" : "500"}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {short}
                    </text>
                    <text
                      x={labelX}
                      y={labelBaselineY}
                      textAnchor={labelAnchor}
                      fill={isSelected || isHover ? "#F4F4F0" : "#B8BCC4"}
                      fontSize={isSelected || isHover ? "10.5" : "9.5"}
                      fontWeight={isSelected ? "600" : "500"}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {short}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {/* Floating Magnetic Hover HUD Card */}
        {hovered && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 w-[236px] border border-[rgba(255,255,255,0.24)] bg-[#14171D]/95 p-3 shadow-2xl backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[13px] font-semibold text-[#F4F4F0]">
                {hovered.normalizedRole}
              </span>
              <span
                className="font-mono-tech text-[10px] font-semibold uppercase"
                style={{ color: verdictColor(hovered.verdict) }}
              >
                {hovered.verdictLabel}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-[rgba(255,255,255,0.09)] pt-2 font-mono-tech text-[10px]">
              <div>
                <div className="text-[#5C616B]">ROLES</div>
                <div className="text-[#F4F4F0]">{hovered.openRoles.toLocaleString("en-US")}</div>
              </div>
              <div>
                <div className="text-[#5C616B]">AI %</div>
                <div className="text-[#F59E0B]">{hovered.aiRequiredPct.toFixed(1)}%</div>
              </div>
              <div>
                <div className="text-[#5C616B]">SR+</div>
                <div className="text-[#F4F4F0]">{hovered.seniorPlusPct.toFixed(1)}%</div>
              </div>
            </div>
            <div className="mt-2 font-mono-tech text-[10px] text-[#9A9EA6]">
              Click bubble to inspect workspace ↵
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
