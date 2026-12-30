#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SHOTS_DIR = process.env.SHOTS_DIR || path.join(ROOT, "qa-shots");
fs.mkdirSync(SHOTS_DIR, { recursive: true });

// Load Playwright from env override or installed package
const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [
  process.env.PLAYWRIGHT_MODULE,
  "playwright",
].filter(Boolean)) {
  try {
    ({ chromium } = require(candidate));
    break;
  } catch {}
}
if (!chromium) {
  throw new Error("Playwright chromium not found. Install playwright or set PLAYWRIGHT_MODULE.");
}

const PORT = Number(process.env.QA_PORT || 8788);
const EXTERNAL_URL = process.env.QA_BASE_URL || "";
const BASE_URL = EXTERNAL_URL || `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`wrangler dev did not become ready within ${timeoutMs}ms`);
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return { width: w, height: h };
}

const server = EXTERNAL_URL
  ? null
  : spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--local"], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });

let serverLog = "";
if (server) {
  server.stdout.on("data", (d) => (serverLog += d.toString()));
  server.stderr.on("data", (d) => (serverLog += d.toString()));
}

try {
  const health = await waitForServer(BASE_URL);

  // 1. Live 4-ATS Worker API Verification (1 real job on EACH of the 4 ATS platforms + SSRF check)
  const compact = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public", "data", "jobs-compact.v2.json"), "utf8"),
  );
  const atsSamples = {};
  for (let i = 0; i < compact.n; i++) {
    const bIdx = compact.c.b[i];
    const [token, company, atsIdx] = compact.boards[bIdx];
    const ats = compact.ats[atsIdx];
    if (!atsSamples[ats] && (compact.c.f[i] & 8)) {
      atsSamples[ats] = {
        atsId: ats.toLowerCase(),
        ats,
        token,
        company,
        id: compact.c.id[i],
        title: compact.c.t[i],
      };
    }
    if (Object.keys(atsSamples).length === 4) break;
  }

  const verifyJobResults = {};
  for (const s of Object.values(atsSamples)) {
    const r = await fetch(
      `${BASE_URL}/api/verify-job?ats=${s.atsId}&token=${encodeURIComponent(s.token)}&id=${encodeURIComponent(s.id)}`,
    );
    const data = await r.json();
    verifyJobResults[s.ats] = {
      httpStatus: data.httpStatus,
      live: data.live,
      latencyMs: data.latencyMs,
      verifiedAtEt: data.verifiedAtEt,
      aiSnippets: data.matchedAiSnippets?.length ?? 0,
      company: s.company,
    };
  }

  const boardPing = await fetch(
    `${BASE_URL}/api/verify-board?ats=smartrecruiters&token=AveryDennison`,
  ).then((r) => r.json());

  const ssrfStatus = (
    await fetch(`${BASE_URL}/api/verify-job?ats=greenhouse&token=evil-ssrf&id=123`)
  ).status;

  // 2. Playwright Live Browser Verification
  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("requestfailed", (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText})`);
    });

    await page.goto(BASE_URL, { waitUntil: "load", timeout: 15000 });
    await page.waitForSelector("h1", { timeout: 10000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);

    const fontsLoaded = await page.evaluate(() =>
      Array.from(document.fonts)
        .filter((f) => f.status === "loaded")
        .map((f) => f.family),
    );
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );

    await page.screenshot({
      path: path.join(SHOTS_DIR, "01_desktop_1440_radar_hero.png"),
      fullPage: false,
    });

    // Test all 8 Blind Critic edge-case queries
    const searchChecks = {};
    const searchInput = page.locator('input[aria-label="Universal role, company, skill, and location search"]');
    const inspectBtn = page.locator('button[type="submit"]:has-text("Inspect")');

    for (const q of [
      "OpenAI",
      "SpaceX",
      "Claude",
      "Remote",
      "Plumber",
      "Frontend Dev",
      "Product Designer",
      "zxqv123",
    ]) {
      await searchInput.fill(q);
      await inspectBtn.click();
      await page.waitForTimeout(220);
      const h1 = await page.locator("h1").first().innerText();
      const bodyText = await page.locator("main").innerText();
      searchChecks[q] = {
        h1,
        hasNaN: /\bNaN\b/.test(bodyText),
        snippet: bodyText.slice(0, 220).replace(/\s+/g, " "),
      };
      if (q === "OpenAI") {
        await page.screenshot({
          path: path.join(SHOTS_DIR, "02_desktop_1440_openai_company.png"),
          fullPage: false,
        });
      }
    }

    // Load Frontend Dev and click KPI 02 (AI / LLM MENTION RATE) -> jumps to Explorer
    await searchInput.fill("Frontend Dev");
    await inspectBtn.click();
    await page.waitForTimeout(250);

    // Download 2400x1350 Receipt PNG
    const downloadPromise = page.waitForEvent("download");
    await page.locator('button:has-text("Receipt PNG")').click();
    const download = await downloadPromise;
    const receiptPath = path.join(SHOTS_DIR, "07_receipt_2400x1350.png");
    await download.saveAs(receiptPath);
    const receiptDims = readPngDimensions(receiptPath);

    // Click KPI 02 -> Explorer filtered to AI Mentioned
    await page.locator('button:has-text("02 AI / LLM MENTION RATE")').click();
    await page.waitForTimeout(350);
    const explorerHeading = await page.locator("h2").first().innerText();
    await page.screenshot({
      path: path.join(SHOTS_DIR, "03_desktop_1440_explorer.png"),
      fullPage: false,
    });

    // Click first job row -> Live Job Verification Drawer
    await page.locator('button:has-text("Verify")').first().click();
    await page.waitForSelector('text=/LIVE VERIFIED|CLOSED ON EMPLOYER ATS/', {
      timeout: 12000,
    });
    await page.waitForTimeout(300);
    const drawerBanner = await page
      .locator('[role="dialog"]')
      .innerText();
    await page.screenshot({
      path: path.join(SHOTS_DIR, "04_desktop_1440_verify_drawer.png"),
      fullPage: false,
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Switch to 03 BOARDS and click Ping Live API on SmartRecruiters or first board
    await page.locator('button:has-text("03 BOARDS")').first().click();
    await page.waitForTimeout(250);
    await page.locator('button:has-text("SmartRecruiters")').first().click();
    await page.waitForTimeout(200);
    await page.locator('button:has-text("Ping Live API")').first().click();
    await page.waitForSelector('text=/HTTP 200/', { timeout: 12000 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "05_desktop_1440_boards.png"),
      fullPage: false,
    });

    // Switch to 04 COMPARE
    await page.locator('button:has-text("04 COMPARE")').first().click();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "06_desktop_1440_compare.png"),
      fullPage: false,
    });

    await ctx.close();

    // Mobile 390x844 & 320x568 check
    const mobileAudit = {};
    for (const [w, h] of [
      [390, 844],
      [320, 568],
    ]) {
      const mCtx = await browser.newContext({
        viewport: { width: w, height: h },
        deviceScaleFactor: 2,
      });
      const mPage = await mCtx.newPage();
      await mPage.goto(BASE_URL, { waitUntil: "load", timeout: 15000 });
      await mPage.waitForSelector("h1", { timeout: 10000 });
      await mPage.waitForTimeout(400);
      const metrics = await mPage.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const headerBtn = document.querySelector("header button");
        const rect = headerBtn ? headerBtn.getBoundingClientRect() : null;
        const wordmarkClipped = rect
          ? rect.right > window.innerWidth || rect.left < 0
          : true;
        return { overflow, wordmarkClipped, headerWidth: rect?.width ?? 0 };
      });
      mobileAudit[`${w}x${h}`] = metrics;
      if (w === 390) {
        await mPage.screenshot({
          path: path.join(SHOTS_DIR, "08_mobile_390_radar.png"),
          fullPage: false,
        });
      }
      await mCtx.close();
    }

    console.log(
      JSON.stringify(
        {
          health,
          ssrfStatus,
          verifyJobResults,
          boardPing: {
            live: boardPing.live,
            httpStatus: boardPing.httpStatus,
            latencyMs: boardPing.latencyMs,
            liveJobCount: boardPing.liveJobCount,
          },
          desktopOverflow,
          fontsLoaded: Array.from(new Set(fontsLoaded)),
          consoleErrors,
          pageErrors,
          failedRequests,
          explorerHeading,
          drawerVerifiedLive: drawerBanner.includes("LIVE VERIFIED"),
          receiptDims,
          searchChecks,
          mobileAudit,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
} finally {
  if (server) {
    server.kill("SIGTERM");
    setTimeout(() => {
      try {
        server.kill("SIGKILL");
      } catch {}
    }, 1500);
  }
}
