import {
  buildIndexedJob,
  type FetchLike,
  type IndexedJob,
} from "../greenhouse.ts";

export interface SmartRecruitersListItem {
  id?: string;
  name?: string;
  ref?: string;
  releasedDate?: string;
  location?: {
    city?: string;
    region?: string;
    country?: string;
    fullLocation?: string;
    remote?: boolean;
  };
  department?: { label?: string };
}

export interface SmartRecruitersDetail {
  id?: string;
  name?: string;
  postingUrl?: string;
  releasedDate?: string;
  location?: SmartRecruitersListItem["location"];
  department?: { label?: string };
  jobAd?: {
    sections?: {
      companyDescription?: { text?: string };
      jobDescription?: { text?: string };
      qualifications?: { text?: string };
      additionalInformation?: { text?: string };
    };
  };
}

export interface SmartRecruitersOptions {
  company?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  detailConcurrency?: number;
}

function formatLocation(loc?: SmartRecruitersListItem["location"]): string {
  if (!loc) return "Unspecified";
  if (loc.fullLocation && loc.fullLocation.trim()) return loc.fullLocation.trim();
  const parts = [loc.city, loc.region, loc.country?.toUpperCase()].filter(
    (p): p is string => typeof p === "string" && p.trim().length > 0,
  );
  if (parts.length > 0) {
    return loc.remote ? `${parts.join(", ")} (Remote)` : parts.join(", ");
  }
  return loc.remote ? "Remote" : "Unspecified";
}

export function normalizeSmartRecruitersJob(
  listItem: SmartRecruitersListItem,
  detail: SmartRecruitersDetail | null,
  fallbackCompany: string,
  boardToken: string,
): IndexedJob {
  const id = String(detail?.id || listItem.id || "").trim();
  const title = String(detail?.name || listItem.name || "").trim();
  if (!id || !title) {
    throw new Error("SmartRecruiters: posting is missing id or name");
  }

  const url =
    (typeof detail?.postingUrl === "string" && detail.postingUrl.trim()) ||
    `https://jobs.smartrecruiters.com/${encodeURIComponent(boardToken)}/${encodeURIComponent(id)}`;

  const sections = detail?.jobAd?.sections;
  const descriptionParts = [
    sections?.companyDescription?.text || "",
    sections?.jobDescription?.text || "",
    sections?.qualifications?.text || "",
    sections?.additionalInformation?.text || "",
  ].filter(Boolean);

  return buildIndexedJob({
    id,
    company: fallbackCompany || boardToken,
    boardToken,
    ats: "SmartRecruiters",
    title,
    location: formatLocation(detail?.location || listItem.location),
    department:
      detail?.department?.label || listItem.department?.label || "General",
    url,
    updatedAt: detail?.releasedDate || listItem.releasedDate || "",
    description: descriptionParts.join(" "),
  });
}

async function fetchJsonWithTimeout<T>(
  url: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next()),
  );
  return results;
}

export async function fetchSmartRecruitersJobs(
  boardToken: string,
  options: SmartRecruitersOptions = {},
): Promise<IndexedJob[]> {
  if (!boardToken || !boardToken.trim()) {
    throw new Error("SmartRecruiters: boardToken is required");
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;
  const detailConcurrency = options.detailConcurrency ?? 22;
  const company = options.company || boardToken;

  // 1. Paginate postings list (100 per page)
  const items: SmartRecruitersListItem[] = [];
  let offset = 0;
  const limit = 100;
  let totalFound = Infinity;

  while (offset < totalFound && offset < 2000) {
    const listUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(boardToken)}/postings?limit=${limit}&offset=${offset}`;
    const page = await fetchJsonWithTimeout<{
      totalFound?: number;
      content?: SmartRecruitersListItem[];
    }>(listUrl, fetchImpl, timeoutMs);

    const content = Array.isArray(page.content) ? page.content : [];
    if (typeof page.totalFound === "number") {
      totalFound = page.totalFound;
    }
    if (content.length === 0) break;
    items.push(...content);
    offset += content.length;
    if (content.length < limit) break;
  }

  // 2. Fetch full posting details in parallel for full jobAd.sections
  const normalized = await runPool(items, detailConcurrency, async (item) => {
    const refUrl =
      typeof item.ref === "string" && item.ref.startsWith("http")
        ? item.ref
        : item.id
          ? `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(boardToken)}/postings/${encodeURIComponent(item.id)}`
          : null;

    let detail: SmartRecruitersDetail | null = null;
    if (refUrl) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          detail = await fetchJsonWithTimeout<SmartRecruitersDetail>(
            refUrl,
            fetchImpl,
            timeoutMs,
          );
          break;
        } catch {
          if (attempt === 2) detail = null;
        }
      }
    }

    if (!item.id && !detail?.id) return null;
    if (!item.name && !detail?.name) return null;
    return normalizeSmartRecruitersJob(item, detail, company, boardToken);
  });

  return normalized.filter((j): j is IndexedJob => j !== null);
}
