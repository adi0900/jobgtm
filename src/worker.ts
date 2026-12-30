/// <reference types="@cloudflare/workers-types" />

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
}

type VerdictCode = "HIRING" | "AI-SHIFTED" | "COOKED" | "SAFE_PHYSICAL";
const ALLOWED_VERDICTS = new Set<VerdictCode>([
  "HIRING",
  "AI-SHIFTED",
  "COOKED",
  "SAFE_PHYSICAL",
]);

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

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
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
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "jobgtm", db: "d1" });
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
