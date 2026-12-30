import type { RoleAnalysisResult } from "./analyzer";

interface ReceiptMeta {
  totalBoards: number;
  totalJobs: number;
  fetchedAtEt: string;
}

const VERDICT_PALETTE: Record<
  string,
  { accent: string; tint: string; border: string }
> = {
  GLOBAL_MARKET: {
    accent: "#22C55E",
    tint: "rgba(34, 197, 94, 0.14)",
    border: "#22C55E",
  },
  HIRING: {
    accent: "#22C55E",
    tint: "rgba(34, 197, 94, 0.14)",
    border: "#22C55E",
  },
  COMPANY_BOARD: {
    accent: "#22C55E",
    tint: "rgba(34, 197, 94, 0.14)",
    border: "#22C55E",
  },
  "AI-SHIFTED": {
    accent: "#F59E0B",
    tint: "rgba(245, 158, 11, 0.14)",
    border: "#F59E0B",
  },
  SKILL_SIGNAL: {
    accent: "#F59E0B",
    tint: "rgba(245, 158, 11, 0.14)",
    border: "#F59E0B",
  },
  COOKED: {
    accent: "#FF4D2E",
    tint: "rgba(255, 77, 46, 0.14)",
    border: "#FF4D2E",
  },
  SAFE_PHYSICAL: {
    accent: "#38BDF8",
    tint: "rgba(56, 189, 248, 0.14)",
    border: "#38BDF8",
  },
  LOCATION_SLICE: {
    accent: "#38BDF8",
    tint: "rgba(56, 189, 248, 0.14)",
    border: "#38BDF8",
  },
  NO_MATCH: {
    accent: "#9A9EA6",
    tint: "rgba(154, 158, 166, 0.14)",
    border: "#9A9EA6",
  },
};

function drawReticle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  ctx.strokeStyle = "rgba(244, 244, 240, 0.45)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.restore();
}

function drawTruncated(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
) {
  let out = text;
  if (ctx.measureText(out).width <= maxWidth) {
    ctx.fillText(out, x, y);
    return;
  }
  while (out.length > 4 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  ctx.fillText(`${out}...`, x, y);
}

/**
 * Renders a crisp 2400x1350 physical pixel (1200x675 @ 2x Retina)
 * Dark-Obsidian Awwwards Receipt PNG in the browser.
 */
export async function renderReceiptPng(
  analysis: RoleAnalysisResult,
  meta: ReceiptMeta,
): Promise<Blob> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const W = 1200;
  const H = 675;
  const SCALE = 2;

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.scale(SCALE, SCALE);

  const pal = VERDICT_PALETTE[analysis.verdict] || VERDICT_PALETTE["AI-SHIFTED"];

  // 1. Deep Obsidian Ground (#07080A) + 24px dot-matrix
  ctx.fillStyle = "#07080A";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
  for (let gx = 16; gx < W; gx += 24) {
    for (let gy = 16; gy < H; gy += 24) {
      ctx.fillRect(gx, gy, 1.2, 1.2);
    }
  }

  // 2. Outer Architectural Frame Inset 32px
  const pad = 32;
  const fw = W - pad * 2;
  const fh = H - pad * 2;

  ctx.fillStyle = "#0D0F13";
  ctx.fillRect(pad, pad, fw, fh);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 0.5, pad + 0.5, fw - 1, fh - 1);

  // 4px top semantic accent bar
  ctx.fillStyle = pal.accent;
  ctx.fillRect(pad, pad, fw, 4);

  // MINOIC [+] corner reticles
  drawReticle(ctx, pad, pad, 7);
  drawReticle(ctx, pad + fw, pad, 7);
  drawReticle(ctx, pad, pad + fh, 7);
  drawReticle(ctx, pad + fw, pad + fh, 7);

  // 3. Header Strip (y=56..96)
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillStyle = "#9A9EA6";
  ctx.fillText("JOBGTM · LIVE MARKET RECEIPT", pad + 28, 76);

  const rightHeader = `6 ATS · ${meta.totalBoards.toLocaleString("en-US")} BOARDS · ${meta.totalJobs.toLocaleString("en-US")} LIVE JOBS · ${meta.fetchedAtEt}`;
  ctx.font = '500 12px "JetBrains Mono", monospace';
  const rhW = ctx.measureText(rightHeader).width;
  ctx.fillStyle = "#22C55E";
  ctx.beginPath();
  ctx.arc(W - pad - 28 - rhW - 12, 72, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#D4D6DC";
  ctx.fillText(rightHeader, W - pad - 28 - rhW, 76);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.beginPath();
  ctx.moveTo(pad, 98);
  ctx.lineTo(W - pad, 98);
  ctx.stroke();

  // 4. Verdict Hero Band (y=124..288)
  ctx.font = '700 48px "Space Grotesk", "Inter Tight", sans-serif';
  ctx.fillStyle = "#F4F4F0";
  drawTruncated(ctx, analysis.normalizedRole, pad + 28, 162, 740);

  // Verdict Stamp Pill
  ctx.font = '600 14px "JetBrains Mono", monospace';
  const stampText = analysis.verdictLabel;
  const stampW = ctx.measureText(stampText).width + 26;
  ctx.fillStyle = pal.tint;
  ctx.fillRect(pad + 28, 182, stampW, 30);
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(pad + 28.5, 182.5, stampW - 1, 29);
  ctx.fillStyle = pal.accent;
  ctx.fillText(stampText, pad + 41, 202);

  // 1-line reality summary
  ctx.font = '400 18px "Inter Tight", sans-serif';
  ctx.fillStyle = "#9A9EA6";
  drawTruncated(ctx, analysis.verdictSummary, pad + 28, 246, 780);

  // Right: Calibrated 180-deg Demand Index Arc Gauge
  const cx = W - pad - 140;
  const cy = 228;
  const radius = 84;

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2);
  ctx.stroke();

  const scorePct = Math.max(0, Math.min(100, analysis.demandScore)) / 100;
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI, Math.PI + Math.PI * scorePct);
  ctx.stroke();

  ctx.font = '700 42px "JetBrains Mono", monospace';
  ctx.fillStyle = "#F4F4F0";
  const scoreStr = String(analysis.demandScore);
  const sw = ctx.measureText(scoreStr).width;
  ctx.fillText(scoreStr, cx - sw / 2, cy - 10);

  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = "#9A9EA6";
  const lbl = "DEMAND INDEX";
  const lw = ctx.measureText(lbl).width;
  ctx.fillText(lbl, cx - lw / 2, cy + 16);

  // 5. 4-Column KPI Strip (y=282..430)
  const kpiY = 282;
  const kpiH = 148;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, kpiY);
  ctx.lineTo(W - pad, kpiY);
  ctx.moveTo(pad, kpiY + kpiH);
  ctx.lineTo(W - pad, kpiY + kpiH);
  ctx.stroke();

  const kpis = [
    {
      num: "01",
      label: "LIVE OPEN ROLES",
      val: analysis.openRoles.toLocaleString("en-US"),
      sub: `${analysis.companiesHiring.toLocaleString("en-US")} / ${analysis.totalBoards.toLocaleString("en-US")} boards hiring`,
      color: "#F4F4F0",
    },
    {
      num: "02",
      label: "AI / LLM MENTION RATE",
      val: analysis.openRoles > 0 ? `${analysis.aiRequiredPct.toFixed(1)}%` : "N/A",
      sub: `${analysis.aiRequiredCount.toLocaleString("en-US")} posts cite AI or LLM`,
      color: "#F59E0B",
    },
    {
      num: "03",
      label: "SENIOR+ SQUEEZE",
      val: analysis.openRoles > 0 ? `${analysis.seniorPlusPct.toFixed(1)}%` : "N/A",
      sub: `Junior share: ${analysis.juniorEntryPct.toFixed(1)}%`,
      color: "#F4F4F0",
    },
    {
      num: "04",
      label: "7-DAY FRESHNESS",
      val: analysis.openRoles > 0 ? `${analysis.fresh7dPct.toFixed(1)}%` : "N/A",
      sub: `${analysis.fresh7dCount.toLocaleString("en-US")} roles updated <=7d`,
      color: "#22C55E",
    },
  ];

  const colW = fw / 4;
  kpis.forEach((k, idx) => {
    const x = pad + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
      ctx.beginPath();
      ctx.moveTo(x + 0.5, kpiY);
      ctx.lineTo(x + 0.5, kpiY + kpiH);
      ctx.stroke();
    }
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = "#9A9EA6";
    ctx.fillText(`${k.num}  ${k.label}`, x + 22, kpiY + 32);

    ctx.font = '700 44px "Space Grotesk", "Inter Tight", sans-serif';
    ctx.fillStyle = k.color;
    ctx.fillText(k.val, x + 22, kpiY + 94);

    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillStyle = "#9A9EA6";
    drawTruncated(ctx, k.sub, x + 22, kpiY + 124, colW - 36);
  });

  // 6. Bottom Proof Strip (y=446..582)
  const leftX = pad + 28;
  const rightX = pad + fw / 2 + 20;

  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillStyle = "#9A9EA6";
  ctx.fillText("TOP HIRING BOARDS", leftX, 464);
  ctx.fillText("TOP EXTRACTED SKILLS & AI SIGNALS", rightX, 464);

  const topC = analysis.topCompanies.slice(0, 4);
  const maxC = Math.max(1, ...topC.map((c) => c.count));
  topC.forEach((c, idx) => {
    const ry = 492 + idx * 24;
    ctx.font = '500 13px "Inter Tight", sans-serif';
    ctx.fillStyle = "#F4F4F0";
    drawTruncated(ctx, `${c.company} (${c.ats})`, leftX, ry, 210);

    const barX = leftX + 220;
    const barMax = 210;
    ctx.fillStyle = "#1C2028";
    ctx.fillRect(barX, ry - 8, barMax, 6);
    ctx.fillStyle = "#F4F4F0";
    ctx.fillRect(barX, ry - 8, Math.max(6, (c.count / maxC) * barMax), 6);

    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillStyle = "#9A9EA6";
    ctx.fillText(String(c.count), barX + barMax + 12, ry);
  });

  const tags = [
    ...analysis.aiTermsTop.slice(0, 3).map((t) => `${t.name} · ${t.pct.toFixed(0)}%`),
    ...analysis.topSkillsToUnlock.slice(0, 5).map((s) => `${s.name} · ${s.pct.toFixed(0)}%`),
  ].slice(0, 6);

  let tx = rightX;
  let ty = 486;
  ctx.font = '500 12px "JetBrains Mono", monospace';
  for (const tag of tags) {
    const tw = ctx.measureText(tag).width + 20;
    if (tx + tw > W - pad - 24) {
      tx = rightX;
      ty += 34;
    }
    ctx.fillStyle = "#14171D";
    ctx.fillRect(tx, ty - 14, tw, 24);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.strokeRect(tx + 0.5, ty - 13.5, tw - 1, 23);
    ctx.fillStyle = "#F4F4F0";
    ctx.fillText(tag, tx + 10, ty + 2);
    tx += tw + 8;
  }

  // 7. Footer Bar (y=594..632)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.beginPath();
  ctx.moveTo(pad, 596);
  ctx.lineTo(W - pad, 596);
  ctx.stroke();

  ctx.font = '400 12px "JetBrains Mono", monospace';
  ctx.fillStyle = "#5C616B";
  ctx.fillText(
    "Verified via 6 live ATS APIs (Greenhouse · Ashby · Recruitee · Lever · Pinpoint · SmartRecruiters)",
    pad + 28,
    622,
  );

  const brandRight = "jobgtm.motionviz.workers.dev · X @Motion_Viz";
  ctx.font = '600 12.5px "JetBrains Mono", monospace';
  const brW = ctx.measureText(brandRight).width;
  ctx.fillStyle = "#F4F4F0";
  ctx.fillText(brandRight, W - pad - 28 - brW, 622);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG export failed"));
    }, "image/png");
  });
}
