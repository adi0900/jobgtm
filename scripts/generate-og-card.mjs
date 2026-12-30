#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_PNG = path.join(ROOT, "public", "og-card.png");

const require = createRequire(import.meta.url);
const { chromium } = require(
  "/Users/shadowslave/MotionViz/fatecast-web/node_modules/playwright",
);

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;600&family=Inter+Tight:wght@600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    background: #F5F4F0;
    color: #111111;
    font-family: "Inter Tight", -apple-system, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .card {
    width: 1128px;
    height: 558px;
    background: #FFFFFF;
    border: 2px solid #111111;
    border-top: 6px solid #D93218;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .topbar {
    height: 58px;
    border-bottom: 1px solid #D8D5CC;
    padding: 0 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: "IBM Plex Mono", monospace;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 7px 14px;
    border: 1px solid #D8D5CC;
    background: #F5F4F0;
    font-size: 13px;
    letter-spacing: 0.05em;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #0F7A4A;
  }
  .main {
    flex: 1;
    padding: 36px 40px 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 32px;
  }
  .left {
    max-width: 710px;
  }
  .headline {
    font-size: 74px;
    font-weight: 700;
    line-height: 0.98;
    letter-spacing: -0.04em;
    color: #111111;
  }
  .sub {
    margin-top: 22px;
    font-size: 24px;
    font-weight: 500;
    line-height: 1.35;
    color: #57554E;
  }
  .badges {
    margin-top: 26px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    font-family: "IBM Plex Mono", monospace;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .badge {
    padding: 7px 13px;
    border: 1.5px solid #111111;
  }
  .b-hire { background: #E8F5EE; color: #0F7A4A; border-color: #0F7A4A; }
  .b-shift { background: #FDF4E3; color: #A35D00; border-color: #A35D00; }
  .b-cook { background: #FDECE9; color: #D93218; border-color: #D93218; }
  .b-safe { background: #EAF0FD; color: #1D4ED8; border-color: #1D4ED8; }
  .dial-box {
    width: 300px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border-left: 1px solid #D8D5CC;
    padding-left: 36px;
  }
  .dial-val {
    font-family: "IBM Plex Mono", monospace;
    font-size: 56px;
    font-weight: 600;
    letter-spacing: -0.03em;
    margin-top: -6px;
  }
  .dial-lbl {
    font-family: "IBM Plex Mono", monospace;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.1em;
    color: #57554E;
    text-transform: uppercase;
    margin-top: 4px;
  }
  .footer {
    height: 62px;
    border-top: 1px solid #D8D5CC;
    background: #F5F4F0;
    padding: 0 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: "IBM Plex Mono", monospace;
  }
  .ats {
    font-size: 13px;
    color: #57554E;
  }
  .domain {
    font-size: 18px;
    font-weight: 600;
    color: #111111;
    letter-spacing: -0.01em;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="topbar">
      <span>JOBGTM · HIRING OR COOKED</span>
      <span class="pill"><span class="dot"></span>4 ATS · 136 BOARDS · 27,666 LIVE ROLES</span>
    </div>
    <div class="main">
      <div class="left">
        <div class="headline">Is your job hiring<br/>or cooked?</div>
        <div class="sub">Type any job title. Instant live market check across 136 official company boards.</div>
        <div class="badges">
          <span class="badge b-hire">● HIRING</span>
          <span class="badge b-shift">● AI-SHIFTED</span>
          <span class="badge b-cook">● COOKED</span>
          <span class="badge b-safe">● SAFE</span>
        </div>
      </div>
      <div class="dial-box">
        <svg width="240" height="145" viewBox="0 0 196 120" fill="none">
          <path d="M 24 94 A 74 74 0 0 1 172 94" stroke="#E5E2D9" stroke-width="8" stroke-linecap="butt"/>
          <path d="M 24 94 A 74 74 0 0 1 144.6 36.5" stroke="#D93218" stroke-width="8" stroke-linecap="butt"/>
          <line x1="98" y1="94" x2="139.6" y2="42.8" stroke="#111111" stroke-width="3"/>
          <circle cx="98" cy="94" r="8" fill="#FFFFFF" stroke="#111111" stroke-width="2.5"/>
          <circle cx="98" cy="94" r="3" fill="#D93218"/>
          <text x="10" y="114" font-family="IBM Plex Mono, monospace" font-size="11" fill="#57554E">0</text>
          <text x="90" y="13" font-family="IBM Plex Mono, monospace" font-size="11" fill="#57554E">50</text>
          <text x="172" y="114" font-family="IBM Plex Mono, monospace" font-size="11" fill="#57554E">100</text>
        </svg>
        <div class="dial-val">71.7%</div>
        <div class="dial-lbl">ROLES CITE AI</div>
      </div>
    </div>
    <div class="footer">
      <span class="ats">Greenhouse · Ashby · Lever · SmartRecruiters · Zero LLM Guesswork</span>
      <span class="domain">jobgtm.motionviz.workers.dev</span>
    </div>
  </div>
</body>
</html>`;

const executablePath =
  "/Users/shadowslave/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell";

const browser = await chromium.launch({
  headless: true,
  executablePath: fs.existsSync(executablePath) ? executablePath : undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: OUT_PNG });
  console.log("Generated", OUT_PNG, fs.statSync(OUT_PNG).size, "bytes");
} finally {
  await browser.close();
}
