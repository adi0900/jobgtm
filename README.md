# JobGTM v3: Is Your Job Hiring or Cooked?

Interactive, real-time job market telemetry instrument scanning **2,986 verified direct-employer boards** and **193,102 full-description live open roles** across **6 zero-key official ATS APIs** (`Greenhouse`, `Ashby`, `Recruitee`, `Lever`, `Pinpoint`, and `SmartRecruiters`) with live per-job and per-board ATS API verification, a global **Cloudflare D1** community ledger, and **$0 per-visitor LLM cost**.

- **Live App:** [https://jobgtm.motionviz.workers.dev](https://jobgtm.motionviz.workers.dev)
- **Built by:** [MotionViz (`@Motion_Viz`)](https://x.com/Motion_Viz)

## Live 6-ATS Snapshot (`Dec 30, 2026, 02:06 AM ET`)

| ATS Platform | Live Boards | Live Full-Description Roles | Share |
| :--- | ---: | ---: | ---: |
| Greenhouse | 1,348 | 118,767 | 61.5% |
| Ashby | 1,075 | 41,978 | 21.7% |
| Recruitee | 245 | 16,084 | 8.3% |
| Lever | 192 | 9,860 | 5.1% |
| Pinpoint | 114 | 3,909 | 2.0% |
| SmartRecruiters | 12 | 2,504 | 1.3% |
| **Total** | **2,986** | **193,102** | **100.0%** |

## What You Can Inspect & Verify Live
- **Global-First Landing & Inline Live Job Feed:** Boots straight into the full `193,102`-job global index with an inline paginated live verifiable job feed directly on page 1. Click any job row or `Verify Live` to live-ping the employer's official ATS API (`HTTP 200`, latency in ms, `ET` timestamp).
- **01 Radar (`2D Market Reality Radar`):** Interactive scatter plot of AI/LLM mention rate vs. Demand Index across 20 benchmark roles. Click any bubble or role chip to drill in, or click `ALL 193,102 LIVE JOBS` / `Esc` to reset.
- **Universal Command Search (`⌘K`):** Multi-entity resolver across job titles (`Software Engineer`, `Frontend Engineer`, `Product Designer`, `Plumber`), 2,986 companies (`OpenAI`, `SpaceX`, `Anthropic`, `Stripe`), skills (`Claude`, `Rust`), and locations (`Remote`) in under `10 ms` client-side.
- **02 Full `193,102`-Job Explorer:** Paginated faceted browser across all 6 ATS platforms, 2,986 companies, AI/LLM signals, seniority tiers, `7d`/`30d` freshness, and remote flags.
- **03 2,986-Board Directory (`/api/verify-board`):** Paginated, searchable employer directory with 1-click live API count verification.
- **04 Role Comparator & `2400×1350` Receipt PNG:** Side-by-side role comparison and instant HTML5 Canvas Retina receipt export (`src/lib/receiptCanvas.ts`).

## Architecture (Built to Survive Viral Load at `$0`)
- **Frontend:** Vite + React 18 + Tailwind CSS served via Cloudflare Workers Static Assets.
- **Sharded Columnar v3 Index:** `scripts/build-static-data.mjs` compiles the `78 MB` NDJSON harvest into `public/data/v3/manifest.json` + `8` parallel `shard-*.json` files (`1.57–2.11 MB` raw each, ~`300–370 KB` Brotli) with TypedArray hydration and dictionary-bitset filtering (`<15 ms` client-side across `193,102` rows).
- **SSRF-Locked 6-ATS Edge Verifier (`src/worker.ts`):** Cloudflare Worker serving `GET /api/verify-job` and `GET /api/verify-board` strictly against the tuple-packed `2,986`-board whitelist (`src/generated/verified-boards.ts`, `HTTP 403` for unknown tokens) with edge caching and streaming byte-count guards for large boards.
- **Data Attribution:** Direct-employer board discovery powered in part by [storesignalhq/ats-job-boards](https://github.com/storesignalhq/ats-job-boards) (CC-BY-4.0) combined with live direct employer ATS APIs. Aggregators and staffing farms are excluded.

## Local Development & Deployment

```bash
npm install
npm test
npm run type-check
npm run build
npx wrangler d1 execute jobgtm-db --remote --file=./schema.sql
npx wrangler deploy
```
