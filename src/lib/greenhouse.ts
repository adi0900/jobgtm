export type SeniorityTier =
  | "junior"
  | "mid"
  | "senior"
  | "staff_lead"
  | "exec"
  | "unspecified";

export type AtsPlatform =
  | "Greenhouse"
  | "Ashby"
  | "Lever"
  | "SmartRecruiters"
  | "Recruitee"
  | "Pinpoint";

export type AtsId =
  | "greenhouse"
  | "ashby"
  | "lever"
  | "smartrecruiters"
  | "recruitee"
  | "pinpoint";

export interface AtsSourceSummary {
  id: AtsId;
  label: AtsPlatform;
  boards: number;
  jobs: number;
}

export interface BoardConfig {
  token: string;
  name: string;
  ok?: boolean;
  status?: number;
  count?: number;
}

export interface GreenhouseJobRecord {
  id?: string | number;
  title?: string;
  absolute_url?: string;
  content?: string;
  updated_at?: string;
  created_at?: string;
  first_published?: string;
  location?: { name?: string };
  departments?: Array<{ name?: string }>;
  company?: { name?: string };
}

export interface IndexedJob {
  id: string;
  company: string;
  boardToken: string;
  ats: AtsPlatform;
  title: string;
  location: string;
  department: string;
  url: string;
  updatedAt: string;
  seniority: SeniorityTier;
  aiRequired: boolean;
  aiTerms: string[];
  skills: string[];
}

export interface BoardFetchSummary {
  token: string;
  company: string;
  ats: AtsPlatform;
  count: number;
  ok: boolean;
  error?: string;
}

export interface LiveJobsIndex {
  version: number;
  fetchedAtUtc: string;
  fetchedAtEt: string;
  totalBoards: number;
  successfulBoards: number;
  totalJobs: number;
  sources: AtsSourceSummary[];
  boards: BoardFetchSummary[];
  jobs: IndexedJob[];
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface GreenhouseOptions {
  company?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : " ";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : " ";
    });
}

export function cleanDescription(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    return "";
  }
  // Greenhouse often double-encodes HTML entities (&lt;p&gt;...&lt;/p&gt;).
  const decoded = decodeHtmlEntities(decodeHtmlEntities(value));
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface TermMatcher {
  label: string;
  regex: RegExp;
}

// Strict word-boundary regexes so substrings like "email", "detail", "retail",
// "paid", "daily", "maintain", "claims", "domain" NEVER trigger aiRequired.
export const AI_TERM_MATCHERS: TermMatcher[] = [
  { label: "AI", regex: /\bai\b/i },
  { label: "Artificial Intelligence", regex: /\bartificial intelligence\b/i },
  { label: "LLM", regex: /\bllms?\b/i },
  { label: "Large Language Model", regex: /\blarge language models?\b/i },
  { label: "Generative AI", regex: /\bgenerative ai\b/i },
  { label: "GenAI", regex: /\bgenai\b/i },
  { label: "Machine Learning", regex: /\bmachine learning\b/i },
  { label: "ChatGPT", regex: /\bchatgpt\b/i },
  { label: "Claude", regex: /\bclaude\b/i },
  { label: "Copilot", regex: /\bcopilot\b/i },
  { label: "Cursor", regex: /\bcursor\b/i },
  { label: "AI Agent", regex: /\bai agents?\b/i },
  { label: "Agentic", regex: /\bagentic\b/i },
  { label: "Prompt Engineering", regex: /\bprompt engineering\b/i },
  { label: "AI Tools", regex: /\bai tools?\b/i },
  { label: "AI Workflows", regex: /\bai workflows?\b/i },
  { label: "Foundation Model", regex: /\bfoundation models?\b/i },
];

export function stripUrlsAndEmails(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, " ")
    .replace(/\b[a-z0-9-]+\.ai\b/gi, " ");
}

export function detectAiSignals(
  title: string,
  description: string,
): { aiRequired: boolean; aiTerms: string[] } {
  const sanitized = stripUrlsAndEmails(`${title} ${description}`);
  const matched: string[] = [];
  for (const matcher of AI_TERM_MATCHERS) {
    if (matcher.regex.test(sanitized)) {
      matched.push(matcher.label);
    }
  }
  return {
    aiRequired: matched.length > 0,
    aiTerms: matched,
  };
}

export function classifySeniority(title: string): SeniorityTier {
  const t = title.trim();
  // Explicit junior/entry/intern/associate markers take precedence so titles like
  // "Associate Product Manager" or "Junior Lead Intern" never inflate Senior+.
  if (
    /\b(junior|jr\.?|entry[- ]level|new grad|new graduate|intern|internship|apprentice|co-op|early career|associate|graduate|level\s*1|l1|ic1)\b/i.test(
      t,
    )
  ) {
    return "junior";
  }
  if (
    /\b(chief|cto|ceo|cfo|coo|cpo|cmo|ciso|vp|vice president|svp|evp|head of|director|managing director)\b/i.test(
      t,
    )
  ) {
    return "exec";
  }
  if (
    /\b(staff|principal|distinguished|fellow|architect|engineering manager|design manager|group product manager|product lead|tech lead|team lead|senior manager|lead)\b/i.test(
      t,
    )
  ) {
    return "staff_lead";
  }
  if (/\b(senior|sr\.?|iii|iv|v|level\s*[4-9]|l[4-9]|ic[4-9])\b/i.test(t)) {
    return "senior";
  }
  // IC "Manager" titles (Product Manager, Marketing Manager, Account Manager, etc.)
  // are mid-level IC roles unless paired with an explicit Senior/Staff/Lead/Director prefix.
  if (
    /\b(mid[- ]level|ii|level\s*[23]|l[23]|ic[23]|product manager|marketing manager|account manager|program manager|project manager|customer success manager|community manager|social media manager|operations manager|content manager)\b/i.test(
      t,
    )
  ) {
    return "mid";
  }
  return "unspecified";
}

// Curated 60-skill taxonomy across engineering, AI/ML, design, product, data,
// video/creative, marketing, ops, and sales.
export const SKILL_TAXONOMY: TermMatcher[] = [
  // Engineering & Infra
  { label: "Python", regex: /\bpython\b/i },
  { label: "TypeScript", regex: /\btypescript\b/i },
  { label: "JavaScript", regex: /\bjavascript\b/i },
  { label: "React", regex: /\breact(?:\.js)?\b/i },
  { label: "Next.js", regex: /\bnext\.?js\b/i },
  { label: "Node.js", regex: /\bnode\.?js\b/i },
  { label: "Go", regex: /\b(?:golang|go\s+programming)\b/i },
  { label: "Rust", regex: /\brust\b/i },
  { label: "C++", regex: /(?:^|[\s(/,])c\+\+(?:$|[\s)/,.])/i },
  { label: "Java", regex: /\bjava\b/i },
  { label: "Swift", regex: /\bswift\b/i },
  { label: "Kotlin", regex: /\bkotlin\b/i },
  { label: "SQL", regex: /\bsql\b/i },
  { label: "PostgreSQL", regex: /\bpostgres(?:ql)?\b/i },
  { label: "GraphQL", regex: /\bgraphql\b/i },
  { label: "REST APIs", regex: /\brest(?:ful)?\s+apis?\b/i },
  { label: "AWS", regex: /\baws\b|\bamazon web services\b/i },
  { label: "GCP", regex: /\bgcp\b|\bgoogle cloud\b/i },
  { label: "Azure", regex: /\bazure\b/i },
  { label: "Kubernetes", regex: /\bkubernetes\b|\bk8s\b/i },
  { label: "Docker", regex: /\bdocker\b/i },
  { label: "Terraform", regex: /\bterraform\b/i },
  { label: "Linux", regex: /\blinux\b/i },
  { label: "CI/CD", regex: /\bci\/cd\b|\bcontinuous integration\b/i },
  { label: "Distributed Systems", regex: /\bdistributed systems?\b/i },
  { label: "Security", regex: /\bcybersecurity\b|\bapplication security\b|\binfosec\b/i },
  // AI / ML / Data
  { label: "PyTorch", regex: /\bpytorch\b/i },
  { label: "TensorFlow", regex: /\btensorflow\b/i },
  { label: "LLMs", regex: /\bllms?\b|\blarge language models?\b/i },
  { label: "Prompt Engineering", regex: /\bprompt engineering\b/i },
  { label: "AI Agents", regex: /\bai agents?\b|\bagentic\b/i },
  { label: "RAG", regex: /\brag\b|\bretrieval[- ]augmented\b/i },
  { label: "CUDA / GPU", regex: /\bcuda\b|\bgpu\b/i },
  { label: "Spark", regex: /\bapache spark\b|\bpyspark\b/i },
  { label: "Snowflake", regex: /\bsnowflake\b/i },
  { label: "dbt", regex: /\bdbt\b/i },
  { label: "Tableau / Looker", regex: /\btableau\b|\blooker\b/i },
  { label: "A/B Testing", regex: /\ba\/b testing\b|\bexperimentation\b/i },
  // Design & Creative
  { label: "Figma", regex: /\bfigma\b/i },
  { label: "Design Systems", regex: /\bdesign systems?\b/i },
  { label: "Prototyping", regex: /\bprototyping\b/i },
  { label: "UX Research", regex: /\bux research\b|\buser research\b/i },
  { label: "Motion Design", regex: /\bmotion design\b|\bafter effects\b/i },
  { label: "Video Editing", regex: /\bpremiere\b|\bdavinci resolve\b|\bvideo editing\b/i },
  { label: "3D / Blender", regex: /\bblender\b|\bcinema 4d\b|\b3d modeling\b/i },
  { label: "Accessibility", regex: /\baccessibility\b|\bwcag\b/i },
  // Product & Marketing
  { label: "Product Strategy", regex: /\bproduct strategy\b|\broadmap\b/i },
  { label: "Copywriting", regex: /\bcopywriting\b|\beditorial\b/i },
  { label: "SEO / Content", regex: /\bseo\b|\bcontent strategy\b/i },
  { label: "Lifecycle / CRM", regex: /\blifecycle\b|\bhubspot\b|\bbraze\b/i },
  { label: "Paid Acquisition", regex: /\bpaid social\b|\bpaid search\b|\bperformance marketing\b/i },
  { label: "Analytics", regex: /\bgoogle analytics\b|\bamplitude\b|\bmixpanel\b/i },
  // Sales, Ops, QA & Support
  { label: "Salesforce", regex: /\bsalesforce\b/i },
  { label: "Enterprise Sales", regex: /\benterprise sales\b|\bquota\b/i },
  { label: "GTM Strategy", regex: /\bgo-to-market\b|\bgtm\b/i },
  { label: "Playwright / Cypress", regex: /\bplaywright\b|\bcypress\b|\bselenium\b/i },
  { label: "Test Automation", regex: /\btest automation\b|\bautomated testing\b/i },
  { label: "Zendesk / Support", regex: /\bzendesk\b|\bintercom\b|\bsla\b/i },
  { label: "Recruiting / ATS", regex: /\bgreenhouse\b|\blever\b|\bsourcing\b/i },
  { label: "Excel / Modeling", regex: /\bfinancial modeling\b|\bexcel\b/i },
];

export function extractSkills(title: string, description: string): string[] {
  const combined = `${title} ${description}`;
  const found: string[] = [];
  for (const item of SKILL_TAXONOMY) {
    if (item.regex.test(combined)) {
      found.push(item.label);
    }
  }
  return found;
}

export function buildIndexedJob(input: {
  id: string;
  company: string;
  boardToken: string;
  ats: AtsPlatform;
  title: string;
  location?: string;
  department?: string;
  url: string;
  updatedAt?: string;
  description: string;
}): IndexedJob {
  const title = input.title.trim();
  const description = cleanDescription(input.description);
  const { aiRequired, aiTerms } = detectAiSignals(title, description);
  const seniority = classifySeniority(title);
  const skills = extractSkills(title, description);

  return {
    id: input.id,
    company: input.company.trim() || input.boardToken,
    boardToken: input.boardToken,
    ats: input.ats,
    title,
    location: input.location?.trim() || "Unspecified",
    department: input.department?.trim() || "General",
    url: input.url,
    updatedAt: input.updatedAt || "",
    seniority,
    aiRequired,
    aiTerms,
    skills,
  };
}

export function normalizeGreenhouseJob(
  raw: GreenhouseJobRecord,
  fallbackCompany = "Unknown company",
  boardToken = "jobs",
): IndexedJob {
  const id = raw.id === undefined ? "" : String(raw.id);
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!id || !title) {
    throw new Error("Greenhouse: job is missing id or title");
  }

  const url =
    typeof raw.absolute_url === "string" && raw.absolute_url.length > 0
      ? raw.absolute_url
      : `https://boards.greenhouse.io/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(id)}`;

  const company =
    typeof raw.company?.name === "string" && raw.company.name.trim().length > 0
      ? raw.company.name.trim()
      : fallbackCompany;

  const location =
    typeof raw.location?.name === "string" && raw.location.name.trim().length > 0
      ? raw.location.name.trim()
      : "Unspecified";

  const department =
    Array.isArray(raw.departments) &&
    raw.departments.length > 0 &&
    typeof raw.departments[0]?.name === "string" &&
    raw.departments[0].name.trim().length > 0
      ? raw.departments[0].name.trim()
      : "General";

  const updatedAt = raw.updated_at || raw.first_published || raw.created_at || "";

  return buildIndexedJob({
    id,
    company,
    boardToken,
    ats: "Greenhouse",
    title,
    location,
    department,
    url,
    updatedAt,
    description: typeof raw.content === "string" ? raw.content : "",
  });
}

export async function fetchGreenhouseJobs(
  boardToken: string,
  options: GreenhouseOptions = {},
): Promise<IndexedJob[]> {
  if (!boardToken || boardToken.trim().length === 0) {
    throw new Error("Greenhouse: boardToken is required");
  }

  const baseUrl = (
    options.baseUrl || "https://boards-api.greenhouse.io"
  ).replace(/\/$/, "");
  const url = `${baseUrl}/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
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
      throw new Error(`Greenhouse: request failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as { jobs?: GreenhouseJobRecord[] };
    if (!Array.isArray(payload.jobs)) {
      throw new Error("Greenhouse: response did not contain a jobs array");
    }

    const normalized: IndexedJob[] = [];
    for (const raw of payload.jobs) {
      if (raw && raw.id !== undefined && typeof raw.title === "string" && raw.title.trim()) {
        normalized.push(
          normalizeGreenhouseJob(
            raw,
            options.company || boardToken,
            boardToken,
          ),
        );
      }
    }
    return normalized;
  } finally {
    clearTimeout(timeout);
  }
}

export function formatEasternTime(date: Date): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  });
  return formatter.format(date);
}
