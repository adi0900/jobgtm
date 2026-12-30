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

const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, "playwright"].filter(
  Boolean,
)) {
  try {
    ({ chromium } = require(candidate));
    break;
  } catch {}
}
if (!chromium) {
  throw new Error(
    "Playwright chromium not found. Install playwright or set PLAYWRIGHT_MODULE.",
  );
}

const PORT = Number(process.env.QA_PORT || 8788);
const EXTERNAL_URL = process.env.QA_BASE_URL || "";
const BASE_URL = EXTERNAL_URL || `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 25000) {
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
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") {
    throw new Error("Invalid PNG file");
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function pickSampleJobsForAll6Ats() {
  const v3Dir = path.join(ROOT, "public", "data", "v3");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(v3Dir, "manifest.json"), "utf8"),
  );
  const found = {};
  for (let s = 0; s < manifest.shardCount && Object.keys(found).length < 6; s++) {
    const sh = JSON.parse(
      fs.readFileSync(path.join(v3Dir, `shard-${s}.json`), "utf8"),
    );
    for (let i = 0; i < sh.n && Object.keys(found).length < 6; i++) {
      const b = manifest.boards[sh.c.b[i]];
      const atsLabel = manifest.ats[b[2]];
      const atsId = atsLabel.toLowerCase();
      if (!found[atsId]) {
        found[atsId] = {
          atsId,
          ats: atsLabel,
          token: b[0],
          company: b[1],
          id: sh.c.id[i],
          title: manifest.titles[sh.c.t[i]],
        };
      }
    }
  }
  return found;
}

async function run() {
  let wranglerProc = null;
  if (!EXTERNAL_URL) {
    wranglerProc = spawn(
      "npx",
      ["wrangler", "dev", "--port", String(PORT), "--local"],
      {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  }

  try {
    const health = await waitForServer(BASE_URL);
    console.log("Health:", health);
    if (health.version !== 3 || health.verifiedBoards !== 2986 || health.atsCount !== 6) {
      throw new Error(`Unexpected health payload: ${JSON.stringify(health)}`);
    }

    // 1. Live-probe /api/verify-job across ALL 6 ATS platforms + /api/verify-board + SSRF 403
    const samples = pickSampleJobsForAll6Ats();
    const atsProofs = {};
    for (const atsId of [
      "greenhouse",
      "ashby",
      "lever",
      "smartrecruiters",
      "recruitee",
      "pinpoint",
    ]) {
      const sample = samples[atsId];
      if (!sample) throw new Error(`Missing sample job for ${atsId}`);
      const qs = new URLSearchParams({
        ats: atsId,
        token: sample.token,
        id: sample.id,
      });
      const r = await fetch(`${BASE_URL}/api/verify-job?${qs.toString()}`);
      const d = await r.json();
      atsProofs[atsId] = {
        company: sample.company,
        token: sample.token,
        id: sample.id,
        live: d.live,
        httpStatus: d.httpStatus,
        latencyMs: d.latencyMs,
        title: d.title,
      };
      if (!d.live || d.httpStatus !== 200) {
        throw new Error(`Live verify failed for ${atsId}: ${JSON.stringify(d)}`);
      }
    }
    console.log("6-ATS /api/verify-job LIVE proofs:", atsProofs);

    const boardRes = await fetch(
      `${BASE_URL}/api/verify-board?ats=greenhouse&token=anthropic`,
    );
    const boardData = await boardRes.json();
    console.log("Board ping (Anthropic):", {
      live: boardData.live,
      httpStatus: boardData.httpStatus,
      latencyMs: boardData.latencyMs,
      liveJobCount: boardData.liveJobCount,
    });
    if (!boardData.live || boardData.httpStatus !== 200) {
      throw new Error(`Board ping failed: ${JSON.stringify(boardData)}`);
    }

    const ssrfRes = await fetch(
      `${BASE_URL}/api/verify-job?ats=greenhouse&token=evil-ssrf-token&id=12345`,
    );
    if (ssrfRes.status !== 403) {
      throw new Error(`Expected SSRF 403, got ${ssrfRes.status}`);
    }
    console.log("SSRF whitelist lock: HTTP 403 PASS");

    // 2. Playwright Browser QA (Desktop 1440x900 + Mobile 390x844 + Mobile 320x844)
    const browser = await chromium.launch({ headless: true });
    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("requestfailed", (req) =>
      failedRequests.push(`${req.url()} (${req.failure()?.errorText})`),
    );

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);

    // Check Global Mode boot state (193,102 — NOT 95!)
    const bodyText = await page.locator("body").innerText();
    if (!bodyText.includes("193,102")) {
      throw new Error("Homepage did not boot in Global Mode showing 193,102!");
    }
    if (!bodyText.includes("LIVE VERIFIABLE JOB FEED")) {
      throw new Error("Homepage Inline Live Verifiable Job Feed missing!");
    }
    const overflow1440 = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    await page.screenshot({
      path: path.join(SHOTS_DIR, "01_global_desktop_1440.png"),
      fullPage: false,
    });

    // Scroll to Inline Live Verifiable Job Feed & capture
    await page.evaluate(() => window.scrollTo(0, 860));
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "02_inline_feed_desktop.png"),
      fullPage: false,
    });

    // Click "Verify Live" on first inline feed job -> Live Verification Drawer
    await page.locator('button:has-text("Verify Live")').first().click();
    await page.waitForSelector('text=LIVE VERIFIED · HTTP 200', { timeout: 12000 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "03_live_drawer_200.png"),
      fullPage: false,
    });
    await page.locator('button[aria-label="Close drawer"]').click();
    await page.waitForTimeout(200);

    // Switch to Frontend Engineer & verify reset pill back to ALL 193,102 LIVE JOBS
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('button:has-text("Frontend Engineer")').first().click();
    await page.waitForSelector('button:has-text("ALL 193,102 LIVE JOBS")', {
      timeout: 8000,
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "04_role_frontend_and_reset.png"),
      fullPage: false,
    });

    // Test Receipt PNG download (2400x1350)
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('button:has-text("PNG")').first().click(),
    ]);
    const dlPath = path.join(SHOTS_DIR, "receipt_test.png");
    await download.saveAs(dlPath);
    const pngDims = readPngDimensions(dlPath);
    if (pngDims.width !== 2400 || pngDims.height !== 1350) {
      throw new Error(`Expected 2400x1350 Receipt PNG, got ${pngDims.width}x${pngDims.height}`);
    }
    fs.unlinkSync(dlPath);

    // Click Reset back to Global Mode
    await page.locator('button:has-text("ALL 193,102 LIVE JOBS")').first().click();
    await page.waitForTimeout(250);

    // Test 8 search edge cases in live browser
    const searchInput = page.locator(
      'input[aria-label="Universal job, company, skill, and location search"]',
    );
    const searchChecks = [
      ["OpenAI", "875"],
      ["SpaceX", "3,631"],
      ["Claude", "SKILL / AI SIGNAL"],
      ["Remote", "LOCATION SLICE"],
      ["Plumber", "OFF THE RADAR"],
      ["Frontend Dev", "Frontend Engineer"],
      ["Product Designer", "Product Designer"],
      ["zxqv123", "0 MATCHING ROLES"],
    ];
    for (const [q, expected] of searchChecks) {
      await searchInput.fill(q);
      await searchInput.press("Enter");
      await page.waitForTimeout(300);
      const txt = await page.locator("main").innerText();
      if (!txt.includes(expected)) {
        throw new Error(`Search "${q}" missing expected "${expected}"`);
      }
      if (q === "OpenAI") {
        await page.screenshot({
          path: path.join(SHOTS_DIR, "05_company_openai.png"),
          fullPage: false,
        });
      }
    }
    console.log("All 8 browser search edge cases PASSED");

    // 02 EXPLORER
    await page.locator('nav button:has-text("02 EXPLORER")').click();
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "06_explorer_193k.png"),
      fullPage: false,
    });

    // 03 BOARDS (2,986 boards paginated)
    await page.locator('nav button:has-text("03 BOARDS")').click();
    await page.waitForTimeout(400);
    const boardsTxt = await page.locator("main").innerText();
    if (!boardsTxt.includes("2,986")) {
      throw new Error("03 BOARDS tab did not display 2,986 boards");
    }
    await page.screenshot({
      path: path.join(SHOTS_DIR, "07_boards_2986.png"),
      fullPage: false,
    });

    // 04 COMPARE
    await page.locator('nav button:has-text("04 COMPARE")').click();
    await page.waitForTimeout(300);

    // Mobile 390x844 & 320x844 checks
    const mobileStats = {};
    for (const width of [390, 320]) {
      const mPage = await browser.newPage({ viewport: { width, height: 844 } });
      mPage.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      mPage.on("pageerror", (err) => pageErrors.push(err.message));
      await mPage.goto(BASE_URL, { waitUntil: "networkidle" });
      await mPage.waitForTimeout(800);
      const stats = await mPage.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const header = document.querySelector("header");
        const headerRect = header ? header.getBoundingClientRect() : null;
        const wm = header?.querySelector("button");
        const wmRect = wm ? wm.getBoundingClientRect() : null;
        const wordmarkClipped =
          !headerRect || !wmRect || wmRect.right > headerRect.right;
        return { overflow, wordmarkClipped };
      });
      mobileStats[width] = stats;
      await mPage.screenshot({
        path: path.join(SHOTS_DIR, `08_mobile_${width}.png`),
        fullPage: false,
      });
      await mPage.close();
      if (stats.overflow > 0 || stats.wordmarkClipped) {
        throw new Error(
          `Mobile ${width}px failed layout check: ${JSON.stringify(stats)}`,
        );
      }
    }

    await browser.close();

    if (consoleErrors.length || pageErrors.length || failedRequests.length) {
      throw new Error(
        `Browser errors detected: console=${JSON.stringify(consoleErrors)}, page=${JSON.stringify(pageErrors)}, net=${JSON.stringify(failedRequests)}`,
      );
    }

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          health,
          overflow1440,
          mobileStats,
          receiptPng: pngDims,
          consoleErrors: 0,
          pageErrors: 0,
          failedRequests: 0,
          shotsDir: SHOTS_DIR,
        },
        null,
        2,
      ),
    );
  } finally {
    if (wranglerProc) {
      wranglerProc.kill("SIGTERM");
    }
  }
}

run().catch((err) => {
  console.error("QA FAILED:", err);
  process.exit(1);
});
