/// <reference types="@cloudflare/workers-types" />
import {
  VERIFIED_BOARDS_MAP,
  type VerifiedBoardEntry,
} from "./generated/verified-boards.ts";
import {
  AI_TERM_MATCHERS,
  cleanDescription,
  stripUrlsAndEmails,
  type AtsId,
  type AtsPlatform,
} from "./lib/greenhouse.ts";

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
}

type VerdictCode =
  | "HIRING"
  | "AI-SHIFTED"
  | "COOKED"
  | "SAFE_PHYSICAL"
  | "COMPANY_BOARD"
  | "SKILL_SIGNAL"
  | "LOCATION_SLICE"
  | "NO_MATCH";

const ALLOWED_VERDICTS = new Set<VerdictCode>([
  "HIRING",
  "AI-SHIFTED",
  "COOKED",
  "SAFE_PHYSICAL",
  "COMPANY_BOARD",
  "SKILL_SIGNAL",
  "LOCATION_SLICE",
  "NO_MATCH",
]);

const ALLOWED_ATS = new Set<AtsId>([
  "greenhouse",
  "ashby",
  "lever",
  "smartrecruiters",
]);

const SAFE_ID_RX = /^[a-zA-Z0-9_-]{1,80}$/;

interface CommunitySummary {
  totalChecks: number;
  checksByRole: Record<string, number>;
  recentChecks: Array<{
    query: string;
    normalizedRole: string;
    verdict: VerdictCode;
    openRoles: number;
    checkedAt: string;
  }>;
}

export interface VerifyJobResponse {
  live: boolean;
  httpStatus: number;
  latencyMs: number;
  verifiedAtEt: string;
  cached: boolean;
  ats: AtsPlatform;
  token: string;
  id: string;
  apiEndpoint: string;
  officialJobUrl: string;
  title: string | null;
  company: string;
  location: string | null;
  updatedAt: string | null;
  descriptionExcerpt: string | null;
  matchedAiSnippets: Array<{ term: string; snippet: string }>;
  rawSnippet: Record<string, unknown>;
  error?: string;
}

export interface VerifyBoardResponse {
  live: boolean;
  httpStatus: number;
  latencyMs: number;
  verifiedAtEt: string;
  cached: boolean;
  ats: AtsPlatform;
  token: string;
  company: string;
  apiEndpoint: string;
  officialBoardUrl: string;
  liveJobCount: number | null;
  snapshotJobCount: number;
  delta: number | null;
  error?: string;
}

function jsonResponse(
  data: unknown,
  status = 200,
  cacheControl = "no-store",
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheControl,
    },
  });
}

function formatEtNow(): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(new Date());
}

function extractAiSnippets(
  title: string,
  plainText: string,
): Array<{ term: string; snippet: string }> {
  const combined = stripUrlsAndEmails(`${title}. ${plainText}`);
  const out: Array<{ term: string; snippet: string }> = [];
  for (const matcher of AI_TERM_MATCHERS) {
    const match = matcher.regex.exec(combined);
    if (!match) continue;
    const idx = match.index;
    const start = Math.max(0, idx - 75);
    const end = Math.min(combined.length, idx + match[0].length + 95);
    const prefix = start > 0 ? "..." : "";
    const suffix = end < combined.length ? "..." : "";
    const snippet = `${prefix}${combined.slice(start, end).trim()}${suffix}`;
    out.push({ term: matcher.label, snippet });
    if (out.length >= 6) break;
  }
  return out;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  accept = "application/json",
): Promise<{ res: Response; latencyMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        accept,
        "user-agent": "JobGTM-LiveVerifier/2.0 (+https://jobgtm.motionviz.workers.dev)",
      },
      signal: controller.signal,
    });
    return { res, latencyMs: Math.max(1, Date.now() - t0) };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyJobLive(
  board: VerifiedBoardEntry,
  id: string,
): Promise<VerifyJobResponse> {
  const encToken = encodeURIComponent(board.token);
  const encId = encodeURIComponent(id);
  const verifiedAtEt = formatEtNow();

  try {
    if (board.atsId === "greenhouse") {
      const apiEndpoint = `https://boards-api.greenhouse.io/v1/boards/${encToken}/jobs/${encId}`;
      const { res, latencyMs } = await fetchWithTimeout(apiEndpoint, 8000);
      if (!res.ok) {
        return {
          live: false,
          httpStatus: res.status,
          latencyMs,
          verifiedAtEt,
          cached: false,
          ats: board.ats,
          token: board.token,
          id,
          apiEndpoint,
          officialJobUrl: `https://boards.greenhouse.io/${encToken}/jobs/${encId}`,
          title: null,
          company: board.company,
          location: null,
          updatedAt: null,
          descriptionExcerpt: null,
          matchedAiSnippets: [],
          rawSnippet: { httpStatus: res.status, ats: "Greenhouse", token: board.token, id },
        };
      }
      const data = (await res.json()) as {
        id?: string | number;
        title?: string;
        location?: { name?: string };
        updated_at?: string;
        absolute_url?: string;
        content?: string;
      };
      const plain = cleanDescription(data.content || "");
      const title = data.title || "";
      return {
        live: true,
        httpStatus: res.status,
        latencyMs,
        verifiedAtEt,
        cached: false,
        ats: board.ats,
        token: board.token,
        id,
        apiEndpoint,
        officialJobUrl:
          data.absolute_url ||
          `https://boards.greenhouse.io/${encToken}/jobs/${encId}`,
        title: title || null,
        company: board.company,
        location: data.location?.name || null,
        updatedAt: data.updated_at || null,
        descriptionExcerpt: plain.slice(0, 1200) || null,
        matchedAiSnippets: extractAiSnippets(title, plain),
        rawSnippet: {
          id: data.id,
          title: data.title,
          location: data.location?.name,
          updated_at: data.updated_at,
          absolute_url: data.absolute_url,
          contentLength: plain.length,
        },
      };
    }

    if (board.atsId === "ashby") {
      // Uses Ashby's lightweight 69.9 KB JobPosting JSON-LD page instead of the 14.4 MB full board JSON
      const officialJobUrl = `https://jobs.ashbyhq.com/${encToken}/${encId}`;
      const apiEndpoint = `https://api.ashbyhq.com/posting-api/job-board/${encToken}`;
      const { res, latencyMs } = await fetchWithTimeout(
        officialJobUrl,
        8000,
        "text/html,application/xhtml+xml",
      );
      if (!res.ok) {
        return {
          live: false,
          httpStatus: res.status,
          latencyMs,
          verifiedAtEt,
          cached: false,
          ats: board.ats,
          token: board.token,
          id,
          apiEndpoint,
          officialJobUrl,
          title: null,
          company: board.company,
          location: null,
          updatedAt: null,
          descriptionExcerpt: null,
          matchedAiSnippets: [],
          rawSnippet: { httpStatus: res.status, ats: "Ashby", token: board.token, id },
        };
      }
      const html = await res.text();
      const ldMatch = html.match(
        /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
      );
      if (!ldMatch) {
        return {
          live: false,
          httpStatus: 404,
          latencyMs,
          verifiedAtEt,
          cached: false,
          ats: board.ats,
          token: board.token,
          id,
          apiEndpoint,
          officialJobUrl,
          title: null,
          company: board.company,
          location: null,
          updatedAt: null,
          descriptionExcerpt: null,
          matchedAiSnippets: [],
          rawSnippet: { httpStatus: res.status, jsonLdFound: false, ats: "Ashby" },
        };
      }
      const ld = JSON.parse(ldMatch[1]) as {
        title?: string;
        description?: string;
        datePosted?: string;
        hiringOrganization?: { name?: string };
        jobLocation?:
          | { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }
          | Array<{ address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }>;
      };
      const plain = cleanDescription(ld.description || "");
      const title = ld.title || "";
      const locObj = Array.isArray(ld.jobLocation) ? ld.jobLocation[0] : ld.jobLocation;
      const addr = locObj?.address;
      const locParts = [addr?.addressLocality, addr?.addressRegion, addr?.addressCountry].filter(Boolean);
      return {
        live: true,
        httpStatus: res.status,
        latencyMs,
        verifiedAtEt,
        cached: false,
        ats: board.ats,
        token: board.token,
        id,
        apiEndpoint,
        officialJobUrl,
        title: title || null,
        company: ld.hiringOrganization?.name || board.company,
        location: locParts.length > 0 ? locParts.join(", ") : null,
        updatedAt: ld.datePosted || null,
        descriptionExcerpt: plain.slice(0, 1200) || null,
        matchedAiSnippets: extractAiSnippets(title, plain),
        rawSnippet: {
          schemaType: "JobPosting (JSON-LD)",
          title: ld.title,
          datePosted: ld.datePosted,
          organization: ld.hiringOrganization?.name || board.company,
          location: locParts.join(", "),
          descriptionLength: plain.length,
        },
      };
    }

    if (board.atsId === "lever") {
      const apiEndpoint = `https://api.lever.co/v0/postings/${encToken}/${encId}?mode=json`;
      const { res, latencyMs } = await fetchWithTimeout(apiEndpoint, 8000);
      if (!res.ok) {
        return {
          live: false,
          httpStatus: res.status,
          latencyMs,
          verifiedAtEt,
          cached: false,
          ats: board.ats,
          token: board.token,
          id,
          apiEndpoint,
          officialJobUrl: `https://jobs.lever.co/${encToken}/${encId}`,
          title: null,
          company: board.company,
          location: null,
          updatedAt: null,
          descriptionExcerpt: null,
          matchedAiSnippets: [],
          rawSnippet: { httpStatus: res.status, ats: "Lever", token: board.token, id },
        };
      }
      const data = (await res.json()) as {
        id?: string;
        text?: string;
        categories?: { location?: string; team?: string };
        createdAt?: number;
        hostedUrl?: string;
        descriptionPlain?: string;
        additionalPlain?: string;
        lists?: Array<{ text?: string; content?: string }>;
      };
      const listText = Array.isArray(data.lists)
        ? data.lists.map((l) => `${l.text || ""} ${cleanDescription(l.content || "")}`).join(" ")
        : "";
      const plain = cleanDescription(
        `${data.descriptionPlain || ""} ${listText} ${data.additionalPlain || ""}`,
      );
      const title = data.text || "";
      const updatedAt =
        typeof data.createdAt === "number"
          ? new Date(data.createdAt).toISOString()
          : null;
      return {
        live: true,
        httpStatus: res.status,
        latencyMs,
        verifiedAtEt,
        cached: false,
        ats: board.ats,
        token: board.token,
        id,
        apiEndpoint,
        officialJobUrl:
          data.hostedUrl || `https://jobs.lever.co/${encToken}/${encId}`,
        title: title || null,
        company: board.company,
        location: data.categories?.location || null,
        updatedAt,
        descriptionExcerpt: plain.slice(0, 1200) || null,
        matchedAiSnippets: extractAiSnippets(title, plain),
        rawSnippet: {
          id: data.id,
          text: data.text,
          location: data.categories?.location,
          team: data.categories?.team,
          createdAt: updatedAt,
          hostedUrl: data.hostedUrl,
        },
      };
    }

    // SmartRecruiters
    const apiEndpoint = `https://api.smartrecruiters.com/v1/companies/${encToken}/postings/${encId}`;
    const { res, latencyMs } = await fetchWithTimeout(apiEndpoint, 8000);
    if (!res.ok) {
      return {
        live: false,
        httpStatus: res.status,
        latencyMs,
        verifiedAtEt,
        cached: false,
        ats: board.ats,
        token: board.token,
        id,
        apiEndpoint,
        officialJobUrl: `https://jobs.smartrecruiters.com/${encToken}/${encId}`,
        title: null,
        company: board.company,
        location: null,
        updatedAt: null,
        descriptionExcerpt: null,
        matchedAiSnippets: [],
        rawSnippet: { httpStatus: res.status, ats: "SmartRecruiters", token: board.token, id },
      };
    }
    const data = (await res.json()) as {
      id?: string;
      name?: string;
      active?: boolean;
      releasedDate?: string;
      postingUrl?: string;
      location?: { fullLocation?: string; city?: string; country?: string };
      jobAd?: {
        sections?: Record<string, { title?: string; text?: string }>;
      };
    };
    const sections = data.jobAd?.sections || {};
    const combinedHtml = [
      sections.jobDescription?.text,
      sections.qualifications?.text,
      sections.additionalInformation?.text,
      sections.companyDescription?.text,
    ]
      .filter(Boolean)
      .join(" ");
    const plain = cleanDescription(combinedHtml);
    const title = data.name || "";
    const location =
      data.location?.fullLocation ||
      [data.location?.city, data.location?.country].filter(Boolean).join(", ") ||
      null;
    return {
      live: data.active !== false,
      httpStatus: res.status,
      latencyMs,
      verifiedAtEt,
      cached: false,
      ats: board.ats,
      token: board.token,
      id,
      apiEndpoint,
      officialJobUrl:
        data.postingUrl ||
        `https://jobs.smartrecruiters.com/${encToken}/${encId}`,
      title: title || null,
      company: board.company,
      location,
      updatedAt: data.releasedDate || null,
      descriptionExcerpt: plain.slice(0, 1200) || null,
      matchedAiSnippets: extractAiSnippets(title, plain),
      rawSnippet: {
        id: data.id,
        name: data.name,
        active: data.active,
        releasedDate: data.releasedDate,
        location,
        postingUrl: data.postingUrl,
      },
    };
  } catch (err) {
    return {
      live: false,
      httpStatus: 504,
      latencyMs: 8000,
      verifiedAtEt,
      cached: false,
      ats: board.ats,
      token: board.token,
      id,
      apiEndpoint: board.officialBoardUrl,
      officialJobUrl: board.officialBoardUrl,
      title: null,
      company: board.company,
      location: null,
      updatedAt: null,
      descriptionExcerpt: null,
      matchedAiSnippets: [],
      rawSnippet: { error: err instanceof Error ? err.message : "Upstream timeout" },
      error: err instanceof Error ? err.message : "Upstream request failed",
    };
  }
}

async function verifyBoardLive(
  board: VerifiedBoardEntry,
): Promise<VerifyBoardResponse> {
  const encToken = encodeURIComponent(board.token);
  const verifiedAtEt = formatEtNow();
  let apiEndpoint = "";

  if (board.atsId === "greenhouse") {
    apiEndpoint = `https://boards-api.greenhouse.io/v1/boards/${encToken}/jobs`;
  } else if (board.atsId === "ashby") {
    apiEndpoint = `https://api.ashbyhq.com/posting-api/job-board/${encToken}`;
  } else if (board.atsId === "lever") {
    apiEndpoint = `https://api.lever.co/v0/postings/${encToken}?mode=json`;
  } else {
    apiEndpoint = `https://api.smartrecruiters.com/v1/companies/${encToken}/postings?limit=1`;
  }

  try {
    const { res, latencyMs } = await fetchWithTimeout(apiEndpoint, 12000);
    if (!res.ok) {
      return {
        live: false,
        httpStatus: res.status,
        latencyMs,
        verifiedAtEt,
        cached: false,
        ats: board.ats,
        token: board.token,
        company: board.company,
        apiEndpoint,
        officialBoardUrl: board.officialBoardUrl,
        liveJobCount: null,
        snapshotJobCount: board.snapshotCount,
        delta: null,
      };
    }

    let liveJobCount: number | null = null;
    if (board.atsId === "greenhouse") {
      const data = (await res.json()) as {
        meta?: { total?: number };
        jobs?: unknown[];
      };
      liveJobCount =
        typeof data.meta?.total === "number"
          ? data.meta.total
          : Array.isArray(data.jobs)
            ? data.jobs.length
            : null;
    } else if (board.atsId === "ashby") {
      const data = (await res.json()) as { jobs?: unknown[] };
      liveJobCount = Array.isArray(data.jobs) ? data.jobs.length : null;
    } else if (board.atsId === "lever") {
      const data = (await res.json()) as unknown[];
      liveJobCount = Array.isArray(data) ? data.length : null;
    } else {
      const data = (await res.json()) as { totalFound?: number };
      liveJobCount = typeof data.totalFound === "number" ? data.totalFound : null;
    }

    return {
      live: true,
      httpStatus: res.status,
      latencyMs,
      verifiedAtEt,
      cached: false,
      ats: board.ats,
      token: board.token,
      company: board.company,
      apiEndpoint,
      officialBoardUrl: board.officialBoardUrl,
      liveJobCount,
      snapshotJobCount: board.snapshotCount,
      delta: liveJobCount !== null ? liveJobCount - board.snapshotCount : null,
    };
  } catch (err) {
    return {
      live: false,
      httpStatus: 504,
      latencyMs: 12000,
      verifiedAtEt,
      cached: false,
      ats: board.ats,
      token: board.token,
      company: board.company,
      apiEndpoint,
      officialBoardUrl: board.officialBoardUrl,
      liveJobCount: null,
      snapshotJobCount: board.snapshotCount,
      delta: null,
      error: err instanceof Error ? err.message : "Board ping timeout",
    };
  }
}

async function readCommunitySummary(db: D1Database): Promise<CommunitySummary> {
  const [counterRes, rolesRes, recentRes] = await db.batch([
    db.prepare("SELECT value FROM meta_counters WHERE key = 'total_checks'"),
    db.prepare(
      "SELECT normalized_role, count FROM role_checks ORDER BY count DESC, normalized_role ASC LIMIT 30",
    ),
    db.prepare(
      "SELECT query, normalized_role, verdict, open_roles, checked_at FROM recent_checks ORDER BY id DESC LIMIT 20",
    ),
  ]);

  const totalChecks = Number(
    (counterRes.results?.[0] as { value?: number } | undefined)?.value ?? 0,
  );

  const checksByRole: Record<string, number> = {};
  for (const row of (rolesRes.results ?? []) as Array<{
    normalized_role: string;
    count: number;
  }>) {
    checksByRole[row.normalized_role] = Number(row.count || 0);
  }

  const recentChecks = (
    (recentRes.results ?? []) as Array<{
      query: string;
      normalized_role: string;
      verdict: string;
      open_roles: number;
      checked_at: string;
    }>
  ).map((r) => ({
    query: r.query,
    normalizedRole: r.normalized_role,
    verdict: (ALLOWED_VERDICTS.has(r.verdict as VerdictCode)
      ? r.verdict
      : "AI-SHIFTED") as VerdictCode,
    openRoles: Number(r.open_roles || 0),
    checkedAt: r.checked_at,
  }));

  return { totalChecks, checksByRole, recentChecks };
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx?: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({
        ok: true,
        service: "jobgtm",
        version: 2,
        verifiedBoards: VERIFIED_BOARDS_MAP.size,
        db: "d1",
      });
    }

    // Real-Time Live ATS Proof: Single Job
    if (url.pathname === "/api/verify-job" && request.method === "GET") {
      const atsRaw = (url.searchParams.get("ats") || "").trim().toLowerCase() as AtsId;
      const token = (url.searchParams.get("token") || "").trim();
      const id = (url.searchParams.get("id") || "").trim();
      const bypassCache = url.searchParams.get("fresh") === "1";

      if (!ALLOWED_ATS.has(atsRaw)) {
        return jsonResponse({ error: "Unsupported ATS platform" }, 400);
      }
      if (!SAFE_ID_RX.test(id)) {
        return jsonResponse({ error: "Invalid job ID format" }, 400);
      }
      const board = VERIFIED_BOARDS_MAP.get(`${atsRaw}:${token}`);
      if (!board) {
        return jsonResponse({ error: "Board token not in 136-board whitelist" }, 403);
      }

      const cache =
        typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
      const cacheKey = new Request(
        `https://jobgtm-cache.internal/api/verify-job?ats=${atsRaw}&token=${encodeURIComponent(token)}&id=${encodeURIComponent(id)}`,
      );

      if (cache && !bypassCache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const payload = (await hit.json()) as VerifyJobResponse;
          return jsonResponse({ ...payload, cached: true }, 200, "public, max-age=60");
        }
      }

      const result = await verifyJobLive(board, id);
      const resp = jsonResponse(result, 200, "public, max-age=60");
      if (cache && result.httpStatus < 500) {
        const toCache = resp.clone();
        if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, toCache));
        else await cache.put(cacheKey, toCache);
      }
      return resp;
    }

    // Real-Time Live ATS Proof: Company Board
    if (url.pathname === "/api/verify-board" && request.method === "GET") {
      const atsRaw = (url.searchParams.get("ats") || "").trim().toLowerCase() as AtsId;
      const token = (url.searchParams.get("token") || "").trim();
      const bypassCache = url.searchParams.get("fresh") === "1";

      if (!ALLOWED_ATS.has(atsRaw)) {
        return jsonResponse({ error: "Unsupported ATS platform" }, 400);
      }
      const board = VERIFIED_BOARDS_MAP.get(`${atsRaw}:${token}`);
      if (!board) {
        return jsonResponse({ error: "Board token not in 136-board whitelist" }, 403);
      }

      const cache =
        typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
      const cacheKey = new Request(
        `https://jobgtm-cache.internal/api/verify-board?ats=${atsRaw}&token=${encodeURIComponent(token)}`,
      );

      if (cache && !bypassCache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const payload = (await hit.json()) as VerifyBoardResponse;
          return jsonResponse({ ...payload, cached: true }, 200, "public, max-age=300");
        }
      }

      const result = await verifyBoardLive(board);
      const resp = jsonResponse(result, 200, "public, max-age=300");
      if (cache && result.httpStatus < 500) {
        const toCache = resp.clone();
        if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, toCache));
        else await cache.put(cacheKey, toCache);
      }
      return resp;
    }

    if (url.pathname === "/api/leaderboard" && request.method === "GET") {
      try {
        const community = await readCommunitySummary(env.DB);
        return jsonResponse({ community });
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "DB read failed" },
          500,
        );
      }
    }

    if (url.pathname === "/api/check" && request.method === "POST") {
      try {
        const body = (await request.json()) as {
          query?: unknown;
          normalizedRole?: unknown;
          verdict?: unknown;
          openRoles?: unknown;
        };

        const rawQuery = String(body.query ?? "").trim().slice(0, 80);
        const normalizedRole = String(body.normalizedRole ?? rawQuery)
          .trim()
          .slice(0, 80);
        const verdict = String(body.verdict ?? "AI-SHIFTED") as VerdictCode;
        const openRoles = Math.max(
          0,
          Math.min(100000, Math.floor(Number(body.openRoles ?? 0) || 0)),
        );

        if (!rawQuery || !normalizedRole || !ALLOWED_VERDICTS.has(verdict)) {
          return jsonResponse({ error: "Invalid check payload" }, 400);
        }

        const nowIso = new Date().toISOString();

        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO meta_counters (key, value) VALUES ('total_checks', 1) ON CONFLICT(key) DO UPDATE SET value = value + 1",
          ),
          env.DB.prepare(
            `INSERT INTO role_checks (normalized_role, count, last_verdict, last_open_roles, updated_at)
             VALUES (?1, 1, ?2, ?3, ?4)
             ON CONFLICT(normalized_role) DO UPDATE SET
               count = count + 1,
               last_verdict = excluded.last_verdict,
               last_open_roles = excluded.last_open_roles,
               updated_at = excluded.updated_at`,
          ).bind(normalizedRole, verdict, openRoles, nowIso),
          env.DB.prepare(
            `INSERT INTO recent_checks (query, normalized_role, verdict, open_roles, checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          ).bind(rawQuery, normalizedRole, verdict, openRoles, nowIso),
          env.DB.prepare(
            `DELETE FROM recent_checks WHERE id NOT IN (SELECT id FROM recent_checks ORDER BY id DESC LIMIT 100)`,
          ),
        ]);

        const community = await readCommunitySummary(env.DB);
        return jsonResponse({ ok: true, community });
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : "DB write failed" },
          500,
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
