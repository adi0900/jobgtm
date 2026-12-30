# JobGTM v2: Is Your Job Hiring or Cooked?

Interactive, real-time tech job reality instrument scanning **136 official company boards** and **27,666 full-description live open roles** across 4 zero-key ATS APIs (`Greenhouse`, `Ashby`, `SmartRecruiters`, and `Lever`) with live per-job and per-board ATS API verification, a global **Cloudflare D1** community ledger, and **$0 per-visitor LLM cost**.

- **Live App:** [https://jobgtm.motionviz.workers.dev](https://jobgtm.motionviz.workers.dev)
- **Built by:** [MotionViz (`@Motion_Viz`)](https://x.com/Motion_Viz)

## Live 4-ATS Snapshot (`Dec 30, 2026, 12:53 AM ET`)

| ATS Platform | Live Boards | Live Full-Description Roles | Share |
| :--- | ---: | ---: | ---: |
| Greenhouse | 72 | 20,038 | 72.4% |
| Ashby | 50 | 5,385 | 19.5% |
| SmartRecruiters | 8 | 1,503 | 5.4% |
| Lever | 6 | 740 | 2.7% |
| **Total** | **136** | **27,666** | **100.0%** |

## What You Can Inspect & Verify Live
- **01 Radar (`2D Market Reality Radar`):** Interactive bubble map plotting AI/LLM mention rate vs. Demand Index across 20 benchmark roles. Hover for live telemetry, click any bubble to inspect, or click any KPI tile, hiring board bar, or skill chip to drill directly into matching jobs.
- **Universal Command Search (`⌘K`):** Multi-entity resolver across job titles (`Frontend Dev`, `Product Designer`, `Plumber`), companies (`OpenAI`, `SpaceX`), skills (`Claude`, `Rust`), and locations (`Remote`) in under `1 ms` client-side.
- **02 Full `27,666`-Job Explorer:** Paginated faceted browser across all 4 ATS platforms, 136 companies, AI/LLM signals, seniority tiers, `7d`/`30d` freshness, and remote flags.
- **Slide-Over Live Verification Drawer (`/api/verify-job`):** Click any job to live-ping the official employer ATS API (`HTTP 200`, latency in ms, `ET` timestamp), read verbatim highlighted AI quotes directly from the live job description, inspect the raw ATS API response, or jump straight to the official apply URL.
- **03 136-Board Directory (`/api/verify-board`):** Live-ping any of the 136 whitelisted company boards directly against Greenhouse, Ashby, Lever, or SmartRecruiters.
- **04 Role Comparator & `2400×1350` Receipt PNG:** Side-by-side role comparison and instant HTML5 Canvas Retina receipt export (`src/lib/receiptCanvas.ts`).

## Architecture (Built to Survive Viral Load at `$0`)
- **Frontend:** Vite + React 18 + Tailwind CSS served via Cloudflare Workers Static Assets.
- **Compact Columnar Index:** `scripts/build-static-data.mjs` compresses the `12.28 MB` raw multi-ATS snapshot into a `3.43 MB` columnar index (`public/data/jobs-compact.v2.json`, ~`708 KB` Brotli) so client-side parsing finishes in ~`9 ms` and multi-entity search across all `27,666` rows finishes in `< 2 ms` with zero LLM API calls.
- **SSRF-Locked Edge Verification & Leaderboard (`src/worker.ts`):** Cloudflare Worker bound to Cloudflare D1 (`jobgtm-db`) serving `GET /api/leaderboard`, `POST /api/check`, `GET /api/verify-job`, and `GET /api/verify-board` strictly against the 136-board generated whitelist (`src/generated/board-whitelist.ts`, HTTP `403` for unknown tokens) with edge caching.

## Local Development & Deployment

```bash
npm install
npm test
npm run type-check
npm run build
npx wrangler d1 execute jobgtm-db --remote --file=./schema.sql
npx wrangler deploy
```

Refresh the live 4-ATS dataset anytime (zero API keys required):

```bash
npm run ingest
```
