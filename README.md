# JobGTM: Is Your Job Hiring or Cooked?

Live deterministic tech job reality engine scanning **136 official company boards** and **27,666 full-description live open roles** across 4 zero-key ATS APIs (`Greenhouse`, `Ashby`, `SmartRecruiters`, and `Lever`) with a global **Cloudflare D1** community leaderboard and **$0 per-visitor LLM cost**.

- **Live App:** [https://jobgtm.motionviz.workers.dev](https://jobgtm.motionviz.workers.dev)
- **Built by:** [MotionViz (`@Motion_Viz`)](https://x.com/Motion_Viz) on top of open-source [adi0900/Job_GTM](https://github.com/adi0900/Job_GTM)

## Live 4-ATS Snapshot (`Dec 30, 2026, 12:53 AM ET`)

| ATS Platform | Live Boards | Live Full-Description Roles | Share |
| :--- | ---: | ---: | ---: |
| Greenhouse | 72 | 20,038 | 72.4% |
| Ashby | 50 | 5,385 | 19.5% |
| SmartRecruiters | 8 | 1,503 | 5.4% |
| Lever | 6 | 740 | 2.7% |
| **Total** | **136** | **27,666** | **100.0%** |

## Architecture (Built to Survive Viral Load at `$0`)
- **Frontend:** Vite + React 18 + Tailwind CSS served via Cloudflare Workers Static Assets.
- **Zero-Latency Initial Paint:** 20 benchmark roles + default view pre-computed into `src/data/initial-state.json`. Custom queries lazily load `public/data/live-jobs-index.json` once from Cloudflare's edge CDN and run deterministic matching client-side in ~15 ms with zero LLM API calls.
- **Global Shared Leaderboard:** Cloudflare Worker (`src/worker.ts`) backed by Cloudflare D1 (`jobgtm-db`) handling `GET /api/leaderboard` and `POST /api/check`.
- **Shareable Receipt Cards:** Native HTML5 Canvas `2400x1350` Retina PNG exporter (`src/lib/receiptCanvas.ts`).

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
