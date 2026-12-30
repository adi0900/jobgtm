#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const tmpHtml = path.join(ROOT, ".og-card-tmp.html");
const outPng = path.join(ROOT, "public", "og-card.png");

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    background: #07080A;
    background-image: radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px);
    background-size: 24px 24px;
    color: #F4F4F0;
    font-family: "Inter Tight", sans-serif;
    padding: 36px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }
  .frame {
    position: relative;
    flex: 1;
    border: 1px solid rgba(255,255,255,0.16);
    background: #0D0F13;
    padding: 38px 42px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .frame::before, .frame::after {
    content: "+";
    position: absolute;
    font-family: "JetBrains Mono", monospace;
    font-size: 14px;
    color: rgba(244,244,240,0.55);
  }
  .frame::before { top: -10px; left: -5px; }
  .frame::after { bottom: -10px; right: -5px; }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    letter-spacing: 0.08em;
    color: #9A9EA6;
    border-bottom: 1px solid rgba(255,255,255,0.09);
    padding-bottom: 18px;
  }
  .live {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #22C55E;
    font-weight: 600;
  }
  .dot { width: 8px; height: 8px; border-radius: 999px; background: #22C55E; }
  .mid {
    display: grid;
    grid-template-columns: 1.25fr 0.95fr;
    gap: 32px;
    align-items: center;
  }
  h1 {
    font-family: "Space Grotesk", sans-serif;
    font-size: 64px;
    font-weight: 700;
    line-height: 1.02;
    letter-spacing: -0.04em;
    color: #F4F4F0;
  }
  .sub {
    margin-top: 20px;
    font-size: 22px;
    line-height: 1.38;
    color: #9A9EA6;
  }
  .radar {
    border: 1px solid rgba(255,255,255,0.12);
    background: #090B0E;
    padding: 14px;
  }
  .radar-title {
    font-family: "JetBrains Mono", monospace;
    font-size: 10.5px;
    letter-spacing: 0.08em;
    color: #9A9EA6;
    margin-bottom: 8px;
  }
  .bot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-top: 1px solid rgba(255,255,255,0.09);
    padding-top: 18px;
    font-family: "JetBrains Mono", monospace;
    font-size: 14px;
  }
  .url { color: #9A9EA6; }
  .brand { color: #F4F4F0; font-weight: 600; }
</style>
</head>
<body>
  <div class="frame">
    <div class="top">
      <div class="live"><span class="dot"></span>136 LIVE BOARDS · 27,666 VERIFIED TECH &amp; AI JOBS</div>
      <div>GREENHOUSE · ASHBY · SMARTRECRUITERS · LEVER</div>
    </div>
    <div class="mid">
      <div>
        <h1>Is your job hiring or cooked?</h1>
        <p class="sub">Click any role. Live-ping the official employer ATS API. Verify every job in one click.</p>
      </div>
      <div class="radar">
        <div class="radar-title">01 // 2D MARKET REALITY RADAR (AI % VS DEMAND)</div>
        <svg viewBox="0 0 380 248" width="100%" height="236">
          <line x1="28" y1="18" x2="28" y2="218" stroke="rgba(255,255,255,0.15)" />
          <line x1="28" y1="218" x2="366" y2="218" stroke="rgba(255,255,255,0.15)" />
          <line x1="197" y1="18" x2="197" y2="218" stroke="rgba(255,255,255,0.1)" stroke-dasharray="3 3" />
          <line x1="28" y1="118" x2="366" y2="118" stroke="rgba(255,255,255,0.1)" stroke-dasharray="3 3" />
          <text x="360" y="210" text-anchor="end" fill="rgba(255,77,46,0.68)" font-size="8.5" font-family="JetBrains Mono">AI-SQUEEZED / COOKED</text>
          <text x="206" y="30" text-anchor="start" fill="rgba(34,197,94,0.62)" font-size="8.5" font-family="JetBrains Mono">AI-SURGING</text>
          <!-- SWE -->
          <circle cx="272" cy="58" r="24" fill="#22C55E" fill-opacity="0.16" stroke="#22C55E" stroke-width="1.5" />
          <text x="272" y="61" text-anchor="middle" fill="#F4F4F0" font-size="9.5" font-family="JetBrains Mono">SWE</text>
          <!-- AI/ML -->
          <circle cx="334" cy="48" r="20" fill="#22C55E" fill-opacity="0.24" stroke="#22C55E" stroke-width="1.5" />
          <text x="334" y="51" text-anchor="middle" fill="#F4F4F0" font-size="9.5" font-family="JetBrains Mono">AI/ML</text>
          <!-- Product Designer -->
          <circle cx="326" cy="99" r="13" fill="#F59E0B" fill-opacity="0.24" stroke="#F59E0B" stroke-width="1.5" />
          <text x="304" y="102" text-anchor="end" fill="#F59E0B" font-size="9" font-family="JetBrains Mono">Prod Des</text>
          <!-- Frontend (Locked reticle) -->
          <circle cx="300" cy="148" r="12" fill="#FF4D2E" fill-opacity="0.34" stroke="#F4F4F0" stroke-width="2" />
          <path d="M 282 134 L 282 130 L 286 130 M 314 130 L 318 130 L 318 134 M 282 162 L 282 166 L 286 166 M 314 166 L 318 166 L 318 162" stroke="#FF4D2E" stroke-width="1.5" fill="none" />
          <text x="300" y="182" text-anchor="middle" fill="#FF4D2E" font-size="9.5" font-weight="600" font-family="JetBrains Mono">Frontend · COOKED</text>
          <!-- Copywriter -->
          <circle cx="226" cy="166" r="8.5" fill="#FF4D2E" fill-opacity="0.22" stroke="#FF4D2E" stroke-width="1.5" />
          <text x="226" y="189" text-anchor="middle" fill="#9A9EA6" font-size="9" font-family="JetBrains Mono">Copy</text>
          <!-- Plumber -->
          <circle cx="44" cy="176" r="8" fill="#38BDF8" fill-opacity="0.26" stroke="#38BDF8" stroke-width="1.5" />
          <text x="60" y="179" fill="#38BDF8" font-size="9" font-family="JetBrains Mono">Plumber · SAFE</text>
        </svg>
      </div>
    </div>
    <div class="bot">
      <div class="url">jobgtm.motionviz.workers.dev</div>
      <div class="brand">@Motion_Viz</div>
    </div>
  </div>
</body>
</html>`;

fs.writeFileSync(tmpHtml, html, "utf8");
const html2pngBin = process.env.HTML2PNG_BIN || "html2png";
execFileSync(html2pngBin, [
  tmpHtml,
  outPng,
  "1200",
  "630",
  "1",
]);
fs.unlinkSync(tmpHtml);
console.log("Rendered public/og-card.png:", fs.statSync(outPng).size, "bytes");
