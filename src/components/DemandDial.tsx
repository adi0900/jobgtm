"use client";

import React from "react";
import type { VerdictCode } from "@/lib/analyzer";

interface DemandDialProps {
  score: number;
  verdict: VerdictCode;
}

const VERDICT_BAR_HEX: Partial<Record<VerdictCode, string>> = {
  HIRING: "#0F7A4A",
  "AI-SHIFTED": "#E09100",
  COOKED: "#D93218",
  SAFE_PHYSICAL: "#1D4ED8",
};

const MAJOR_LABELS = [0, 20, 40, 60, 80, 100];

export function DemandDial({ score, verdict }: DemandDialProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const barColor = VERDICT_BAR_HEX[verdict];

  // 180-degree semi-circular calibrated scale centered at (98, 94), radius 70
  const cx = 98;
  const cy = 94;
  const r = 70;
  const arcLength = Math.PI * r;
  const dashOffset = arcLength * (1 - clamped / 100);
  // Needle rotates from -90 deg (left / 0) to +90 deg (right / 100)
  const needleAngle = -90 + (clamped / 100) * 180;

  const ticks = Array.from({ length: 21 }, (_, idx) => {
    const val = idx * 5;
    const deg = 180 - (val / 100) * 180;
    const rad = (deg * Math.PI) / 180;
    const isMajor = val % 20 === 0;
    const innerR = isMajor ? r - 11 : r - 7;
    const outerR = r - 1;
    const labelR = r + 13;

    return {
      val,
      isMajor,
      x1: cx + Math.cos(rad) * innerR,
      y1: cy - Math.sin(rad) * innerR,
      x2: cx + Math.cos(rad) * outerR,
      y2: cy - Math.sin(rad) * outerR,
      lx: cx + Math.cos(rad) * labelR,
      ly: cy - Math.sin(rad) * labelR,
    };
  });

  return (
    <div className="flex flex-col items-center select-none shrink-0">
      <svg
        width="196"
        height="112"
        viewBox="0 0 196 112"
        role="img"
        aria-label={`Demand Index ${clamped} out of 100`}
        className="overflow-visible"
      >
        {/* Background calibrated track */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#ECEAE3"
          strokeWidth="4"
          strokeLinecap="butt"
        />

        {/* Semantic active arc */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={barColor}
          strokeWidth="4"
          strokeLinecap="butt"
          strokeDasharray={arcLength}
          strokeDashoffset={dashOffset}
          className="dial-arc"
        />

        {/* 21 precision Braun radial ticks */}
        {ticks.map((t) => (
          <g key={t.val}>
            <line
              x1={t.x1.toFixed(2)}
              y1={t.y1.toFixed(2)}
              x2={t.x2.toFixed(2)}
              y2={t.y2.toFixed(2)}
              stroke={t.isMajor ? "#111111" : "#C8C4B8"}
              strokeWidth={t.isMajor ? "1.5" : "1"}
            />
            {MAJOR_LABELS.includes(t.val) && (
              <text
                x={t.lx.toFixed(2)}
                y={(t.ly + 3).toFixed(2)}
                textAnchor="middle"
                fill="#57554E"
                fontSize="9"
                fontFamily="var(--font-mono), monospace"
                fontWeight="500"
              >
                {t.val}
              </text>
            )}
          </g>
        ))}

        {/* Precision needle */}
        <g
          className="dial-needle"
          style={{ transform: `rotate(${needleAngle}deg)` }}
        >
          <line
            x1={cx}
            y1={cy}
            x2={cx}
            y2={cy - (r - 14)}
            stroke="#111111"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </g>

        {/* Center pivot disc (Braun 7px disc) */}
        <circle cx={cx} cy={cy} r="3.5" fill={barColor} />
        <circle
          cx={cx}
          cy={cy}
          r="5.5"
          fill="none"
          stroke="#111111"
          strokeWidth="1"
        />
      </svg>

      {/* Score readout centered below pivot */}
      <div className="flex flex-col items-center -mt-2">
        <span className="font-mono-tech text-[36px] sm:text-[42px] font-semibold leading-none tracking-[-0.03em] text-[#111111]">
          {clamped}
        </span>
        <span className="font-mono-tech text-[10px] font-medium uppercase tracking-[0.09em] text-[#57554E] mt-1">
          /100 DEMAND INDEX
        </span>
      </div>
    </div>
  );
}
