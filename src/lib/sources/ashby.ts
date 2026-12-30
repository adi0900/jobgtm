import {
  buildIndexedJob,
  type FetchLike,
  type IndexedJob,
} from "../greenhouse.ts";

export interface AshbyJobRecord {
  id?: string;
  title?: string;
  location?: string;
  department?: string;
  team?: string;
  publishedAt?: string;
  updatedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
}

export interface AshbyOptions {
  company?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function normalizeAshbyJob(
  raw: AshbyJobRecord,
  fallbackCompany: string,
  boardToken: string,
): IndexedJob {
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!id || !title) {
    throw new Error("Ashby: job is missing id or title");
  }

  const url =
    (typeof raw.jobUrl === "string" && raw.jobUrl.trim()) ||
    (typeof raw.applyUrl === "string" && raw.applyUrl.trim()) ||
    `https://jobs.ashbyhq.com/${encodeURIComponent(boardToken)}/${encodeURIComponent(id)}`;

  const description =
    typeof raw.descriptionPlain === "string" && raw.descriptionPlain.trim()
      ? raw.descriptionPlain
      : typeof raw.descriptionHtml === "string"
        ? raw.descriptionHtml
        : "";

  return buildIndexedJob({
    id,
    company: fallbackCompany || boardToken,
    boardToken,
    ats: "Ashby",
    title,
    location: raw.location || "Unspecified",
    department: raw.department || raw.team || "General",
    url,
    updatedAt: raw.publishedAt || raw.updatedAt || "",
    description,
  });
}

export async function fetchAshbyJobs(
  boardToken: string,
  options: AshbyOptions = {},
): Promise<IndexedJob[]> {
  if (!boardToken || !boardToken.trim()) {
    throw new Error("Ashby: boardToken is required");
  }

  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardToken)}`;
  const fetchImpl = options.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 30_000,
  );

  try {
    const response = await fetchImpl(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Ashby: request failed with HTTP ${response.status}`);
    }
    const payload = (await response.json()) as { jobs?: AshbyJobRecord[] };
    if (!Array.isArray(payload.jobs)) {
      throw new Error("Ashby: response did not contain a jobs array");
    }

    const out: IndexedJob[] = [];
    for (const raw of payload.jobs) {
      if (raw && raw.id && typeof raw.title === "string" && raw.title.trim()) {
        out.push(
          normalizeAshbyJob(raw, options.company || boardToken, boardToken),
        );
      }
    }
    return out;
  } finally {
    clearTimeout(timeout);
  }
}
