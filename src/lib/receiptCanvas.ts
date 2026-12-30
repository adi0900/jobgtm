import type { RoleAnalysisResult, VerdictCode } from "./analyzer";

interface VerdictTheme {
  ink: string;
  bg: string;
  bar: string;
}

const VERDICT_THEMES: Record<VerdictCode, VerdictTheme> = {
  HIRING: { ink: "#0F7A4A", bg: "#E8F5EE", bar: "#0F7A4A" },
  "AI-SHIFTED": { ink: "#A35D00", bg: "#FDF4E3", bar: "#E09100" },
  COOKED: { ink: "#D93218", bg: "#FDECE9", bar: "#D93218" },
  SAFE_PHYSICAL: { ink: "#1D4ED8", bg: "#EAF0FD", bar: "#1D4ED8" },
};

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + "...").width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.trimEnd() + "...";
}

function drawBraunDial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  score: number,
  barColor: string,
  monoFont: string,
) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));

  // Background track
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, 0, false);
  ctx.strokeStyle = "#ECEAE3";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Semantic active arc
  const endAngle = Math.PI + (clamped / 100) * Math.PI;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, endAngle, false);
  ctx.strokeStyle = barColor;
  ctx.lineWidth = 4;
  ctx.stroke();

  // 21 radial ticks
  for (let i = 0; i <= 20; i += 1) {
    const val = i * 5;
    const rad = Math.PI - (val / 100) * Math.PI;
    const isMajor = val % 20 === 0;
    const innerR = isMajor ? r - 11 : r - 7;
    const outerR = r - 1;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * innerR, cy - Math.sin(rad) * innerR);
    ctx.lineTo(cx + Math.cos(rad) * outerR, cy - Math.sin(rad) * outerR);
    ctx.strokeStyle = isMajor ? "#111111" : "#C8C4B8";
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.stroke();

    if (isMajor) {
      const labelR = r + 14;
      ctx.font = `500 9px ${monoFont}`;
      ctx.fillStyle = "#57554E";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        String(val),
        cx + Math.cos(rad) * labelR,
        cy - Math.sin(rad) * labelR,
      );
    }
  }

  // Needle
  const needleRad = Math.PI - (clamped / 100) * Math.PI;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(
    cx + Math.cos(needleRad) * (r - 14),
    cy - Math.sin(needleRad) * (r - 14),
  );
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 1.75;
  ctx.stroke();

  // Pivot disc
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fillStyle = barColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Score readout below pivot
  ctx.font = `600 42px ${monoFont}`;
  ctx.fillStyle = "#111111";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(clamped), cx, cy + 12);

  ctx.font = `500 10px ${monoFont}`;
  ctx.fillStyle = "#57554E";
  ctx.fillText("/100 DEMAND INDEX", cx, cy + 58);
}

export async function generateReceiptPngDataUrl(
  analysis: RoleAnalysisResult,
  fetchedAtEt: string,
): Promise<string> {
  if (typeof document !== "undefined" && document.fonts) {
    await document.fonts.ready;
  }

  const canvas = document.createElement("canvas");
  // Physical 2400x1350 (1200x675 logical @ 2x Retina)
  canvas.width = 2400;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.scale(2, 2);

  // Resolve loaded Next.js font families from document computed styles
  const rootStyle =
    typeof window !== "undefined"
      ? getComputedStyle(document.documentElement)
      : null;
  const sansVar = rootStyle?.getPropertyValue("--font-sans").trim();
  const monoVar = rootStyle?.getPropertyValue("--font-mono").trim();
  const sansFont = sansVar
    ? `${sansVar}, "Inter Tight", sans-serif`
    : '"Inter Tight", -apple-system, sans-serif';
  const monoFont = monoVar
    ? `${monoVar}, "IBM Plex Mono", monospace`
    : '"IBM Plex Mono", monospace';

  const theme = VERDICT_THEMES[analysis.verdict];
  const isZeroSafe =
    analysis.verdict === "SAFE_PHYSICAL" && analysis.openRoles === 0;

  // 1. Paper background + outer architectural frame
  ctx.fillStyle = "#F5F4F0";
  ctx.fillRect(0, 0, 1200, 675);

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(32, 32, 1136, 611);

  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 1;
  ctx.strokeRect(32.5, 32.5, 1135, 610);

  // 4px top semantic accent bar
  ctx.fillStyle = theme.ink;
  ctx.fillRect(32, 32, 1136, 4);

  // 2. Header strip (y=56..96)
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `600 13px ${monoFont}`;
  ctx.fillStyle = "#57554E";
  ctx.fillText("HIRING OR COOKED · LIVE MARKET RECEIPT", 64, 74);

  const shortEt = fetchedAtEt.replace(/,?\s+\d{1,2}:\d{2}\s*[AP]M/i, "");
  ctx.textAlign = "right";
  ctx.font = `500 13px ${monoFont}`;
  ctx.fillText(
    `4 ATS · ${analysis.totalBoards} BOARDS · ${analysis.totalIndexJobs.toLocaleString("en-US")} LIVE ROLES · ${shortEt.toUpperCase()}`,
    1136,
    74,
  );

  // Divider y=108
  ctx.beginPath();
  ctx.moveTo(32, 108.5);
  ctx.lineTo(1168, 108.5);
  ctx.strokeStyle = "#D8D5CC";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 3. Hero Verdict Band (y=128..288)
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `700 46px ${sansFont}`;
  ctx.fillStyle = "#111111";
  const displayTitle = truncateText(ctx, analysis.normalizedRole, 760);
  ctx.fillText(displayTitle, 64, 130);

  // Rectilinear Verdict Stamp (y=194)
  ctx.font = `600 18px ${monoFont}`;
  const stampText = analysis.verdictLabel.toUpperCase();
  const stampWidth = Math.ceil(ctx.measureText(stampText).width) + 46;
  const stampX = 64;
  const stampY = 192;
  const stampH = 38;

  ctx.fillStyle = theme.bg;
  ctx.fillRect(stampX, stampY, stampWidth, stampH);
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(stampX + 0.5, stampY + 0.5, stampWidth - 1, stampH - 1);

  // 6px dot inside stamp
  ctx.beginPath();
  ctx.arc(stampX + 16, stampY + stampH / 2, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = theme.ink;
  ctx.fill();

  ctx.fillStyle = theme.ink;
  ctx.textBaseline = "middle";
  ctx.fillText(stampText, stampX + 28, stampY + stampH / 2 + 1);

  // 1-line plain-English reality summary (y=250)
  ctx.font = `400 17.5px ${sansFont}`;
  ctx.fillStyle = "#57554E";
  ctx.textBaseline = "top";
  const cleanSummary = analysis.verdictSummary.replace(/[—–]/g, ", ");
  ctx.fillText(truncateText(ctx, cleanSummary, 845), 64, 250);

  // Braun calibrated dial on right
  drawBraunDial(ctx, 1028, 212, 68, analysis.demandScore, theme.bar, monoFont);

  // Divider y=304
  ctx.beginPath();
  ctx.moveTo(32, 304.5);
  ctx.lineTo(1168, 304.5);
  ctx.strokeStyle = "#D8D5CC";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 4. 4-Column KPI Strip (y=304..456, 4 equal 284px cells)
  const kpis = [
    {
      label: "01 LIVE OPEN ROLES",
      value: analysis.openRoles.toLocaleString("en-US"),
      sub: `${analysis.shareOfIndexPct}% of ${analysis.totalIndexJobs.toLocaleString("en-US")} live roles`,
    },
    {
      label: "02 AI / LLM MENTION RATE",
      value: isZeroSafe ? "N/A" : `${analysis.aiRequiredPct}%`,
      sub: isZeroSafe
        ? "Not tracked on software ATS boards"
        : `${analysis.aiRequiredCount.toLocaleString("en-US")} posts cite AI, LLM, or agents`,
    },
    {
      label: "03 SENIOR+ SQUEEZE",
      value: isZeroSafe ? "N/A" : `${analysis.seniorPlusPct}%`,
      sub: isZeroSafe
        ? "Physical trade outside tech bands"
        : `${analysis.seniorPlusPct}% Senior+ · ${analysis.juniorEntryPct}% Junior`,
    },
    {
      label: "04 7-DAY FRESHNESS",
      value: isZeroSafe ? "N/A" : `${analysis.fresh7dPct}%`,
      sub: isZeroSafe
        ? "Outside software ATS refresh cycle"
        : `${analysis.fresh7dCount.toLocaleString("en-US")} updated in 7d · ${analysis.fresh30dPct}% in 30d`,
    },
  ];

  kpis.forEach((cell, i) => {
    const cellX = 32 + i * 284;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(cellX + 0.5, 304);
      ctx.lineTo(cellX + 0.5, 456);
      ctx.strokeStyle = "#D8D5CC";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `500 11px ${monoFont}`;
    ctx.fillStyle = "#57554E";
    ctx.fillText(cell.label, cellX + 24, 326);

    ctx.font = `700 44px ${sansFont}`;
    ctx.fillStyle = "#111111";
    ctx.fillText(cell.value, cellX + 24, 354);

    ctx.font = `400 12px ${monoFont}`;
    ctx.fillStyle = "#57554E";
    ctx.fillText(truncateText(ctx, cell.sub, 240), cellX + 24, 416);
  });

  // Divider y=456
  ctx.beginPath();
  ctx.moveTo(32, 456.5);
  ctx.lineTo(1168, 456.5);
  ctx.strokeStyle = "#D8D5CC";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 5. Bottom Proof Strip (y=474..584)
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `500 11px ${monoFont}`;
  ctx.fillStyle = "#57554E";
  ctx.fillText("TOP HIRING NOW", 64, 474);
  ctx.fillText("SURVIVAL SKILLS", 680, 474);

  // Left: Top 4 companies with inline horizontal hairline bars
  const top4 = analysis.topCompanies.slice(0, 4);
  const maxCompanyCount = top4[0]?.count || 1;
  if (top4.length === 0) {
    ctx.font = `400 14px ${sansFont}`;
    ctx.fillStyle = "#8C8980";
    ctx.fillText("0 matching tech Greenhouse boards", 64, 502);
  } else {
    top4.forEach((comp, idx) => {
      const rowY = 498 + idx * 21;
      ctx.font = `500 13px ${sansFont}`;
      ctx.fillStyle = "#111111";
      ctx.textAlign = "left";
      ctx.fillText(truncateText(ctx, comp.company, 150), 64, rowY);

      const barX = 230;
      const barW = 310;
      ctx.fillStyle = "#ECEAE3";
      ctx.fillRect(barX, rowY + 6, barW, 4);
      ctx.fillStyle = "#111111";
      ctx.fillRect(
        barX,
        rowY + 6,
        Math.max(4, Math.round((comp.count / maxCompanyCount) * barW)),
        4,
      );

      ctx.font = `600 12px ${monoFont}`;
      ctx.fillStyle = "#111111";
      ctx.textAlign = "right";
      ctx.fillText(String(comp.count), 616, rowY + 1);
    });
  }

  // Right: Top 4 skills in rectilinear hairline boxes
  const skills4 = analysis.topSkillsToUnlock.slice(0, 4);
  if (skills4.length === 0) {
    ctx.textAlign = "left";
    ctx.font = `400 14px ${sansFont}`;
    ctx.fillStyle = "#8C8980";
    ctx.fillText("Physical hands-on trade outside software skill tags", 680, 502);
  } else {
    let sx = 680;
    let sy = 500;
    for (const sk of skills4) {
      const tag = `${sk.name} · ${sk.pct}%`;
      ctx.font = `500 12px ${monoFont}`;
      const tw = Math.ceil(ctx.measureText(tag).width) + 20;
      if (sx + tw > 1136) {
        sx = 680;
        sy += 36;
      }
      ctx.fillStyle = "#F5F4F0";
      ctx.fillRect(sx, sy, tw, 28);
      ctx.strokeStyle = "#D8D5CC";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, sy + 0.5, tw - 1, 27);

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111111";
      ctx.fillText(tag, sx + 10, sy + 14);
      sx += tw + 8;
    }
  }

  // 6. Footer (hairline at y=592)
  ctx.beginPath();
  ctx.moveTo(32, 592.5);
  ctx.lineTo(1168, 592.5);
  ctx.strokeStyle = "#D8D5CC";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `400 12px ${monoFont}`;
  ctx.fillStyle = "#8C8980";
  ctx.fillText(
    "Source: Job_GTM live 4-ATS snapshot (Greenhouse, Ashby, Lever, SmartRecruiters)",
    64,
    618,
  );

  ctx.textAlign = "right";
  ctx.font = `600 13px ${monoFont}`;
  ctx.fillStyle = "#111111";
  ctx.fillText("jobgtm.motionviz.workers.dev · X @Motion_Viz", 1136, 618);

  return canvas.toDataURL("image/png");
}

export async function downloadReceiptPng(
  analysis: RoleAnalysisResult,
  fetchedAtEt: string,
): Promise<void> {
  const dataUrl = await generateReceiptPngDataUrl(analysis, fetchedAtEt);
  const slug = analysis.normalizedRole
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `hiring-or-cooked-${slug || "role"}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
