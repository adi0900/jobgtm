import {
  buildIndexedJob,
  type FetchLike,
  type IndexedJob,
} from "../greenhouse.ts";

export interface LeverPostingRecord {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  descriptionPlain?: string;
  description?: string;
  additionalPlain?: string;
  additional?: string;
  lists?: Array<{ text?: string; content?: string }>;
  categories?: {
    location?: string;
    team?: string;
    department?: string;
  };
}

export interface LeverOptions {
  company?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function normalizeLeverJob(
  raw: LeverPostingRecord,
  fallbackCompany: string,
  boardToken: string,
): IndexedJob {
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const title = typeof raw.text === "string" ? raw.text.trim() : "";
  if (!id || !title) {
    throw new Error("Lever: posting is missing id or text");
  }

  const url =
    (typeof raw.hostedUrl === "string" && raw.hostedUrl.trim()) ||
    (typeof raw.applyUrl === "string" && raw.applyUrl.trim()) ||
    `https://jobs.lever.co/${encodeURIComponent(boardToken)}/${encodeURIComponent(id)}`;

  const listText = Array.isArray(raw.lists)
    ? raw.lists
        .map((l) => `${l.text || ""} ${l.content || ""}`)
        .join(" ")
    : "";

  const descriptionParts = [
    raw.descriptionPlain || raw.description || "",
    listText,
    raw.additionalPlain || raw.additional || "",
  ].filter(Boolean);

  const updatedAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? new Date(raw.createdAt).toISOString()
      : "";

  return buildIndexedJob({
    id,
    company: fallbackCompany || boardToken,
    boardToken,
    ats: "Lever",
    title,
    location: raw.categories?.location || "Unspecified",
    department:
      raw.categories?.department || raw.categories?.team || "General",
    url,
    updatedAt,
    description: descriptionParts.join(" "),
  });
}

export async function fetchLeverJobs(
  boardToken: string,
  options: LeverOptions = {},
): Promise<IndexedJob[]> {
  if (!boardToken || !boardToken.trim()) {
    throw new Error("Lever: boardToken is required");
  }

  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(boardToken)}?mode=json`;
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
      throw new Error(`Lever: request failed with HTTP ${response.status}`);
    }
    const payload = (await response.json()) as LeverPostingRecord[];
    if (!Array.isArray(payload)) {
      throw new Error("Lever: response was not a postings array");
    }

    const out: IndexedJob[] = [];
    for (const raw of payload) {
      if (raw && raw.id && typeof raw.text === "string" && raw.text.trim()) {
        out.push(
          normalizeLeverJob(raw, options.company || boardToken, boardToken),
        );
      }
    }
    return out;
  } finally {
    clearTimeout(timeout);
  }
}
