import type { IndexedJob } from "./greenhouse.ts";

export interface RoleDefinition {
  id: string;
  label: string;
  benchmark?: boolean;
  aliases: string[];
  titleInclude: RegExp[];
  titleExclude?: RegExp[];
  departmentBoost?: RegExp[];
  requireJunior?: boolean;
}

export const PHYSICAL_TRADES: Array<{ label: string; patterns: RegExp[] }> = [
  { label: "Plumber", patterns: [/\bplumber\b/i, /\bplumbing\b/i] },
  { label: "Electrician", patterns: [/\belectrician\b/i] },
  { label: "Nurse", patterns: [/\bnurse\b/i, /\brn\b/i, /\bnursing\b/i] },
  { label: "Doctor / Physician", patterns: [/\bdoctor\b/i, /\bphysician\b/i, /\bsurgeon\b/i] },
  { label: "Chef / Cook", patterns: [/\bchef\b/i, /\bline cook\b/i, /\bpastry\b/i] },
  { label: "Carpenter", patterns: [/\bcarpenter\b/i, /\bwoodworker\b/i] },
  { label: "Mechanic", patterns: [/\bauto mechanic\b/i, /\bcar mechanic\b/i, /\bmechanic\b/i] },
  { label: "Teacher", patterns: [/\bteacher\b/i, /\bprofessor\b/i] },
  { label: "Barber / Stylist", patterns: [/\bbarber\b/i, /\bhairstylist\b/i, /\bhairdresser\b/i] },
  { label: "Dentist", patterns: [/\bdentist\b/i, /\bdental hygienist\b/i] },
  { label: "Pilot", patterns: [/\bpilot\b/i] },
  { label: "Firefighter", patterns: [/\bfirefighter\b/i] },
  { label: "Welder", patterns: [/\bwelder\b/i, /\bwelding\b/i] },
  { label: "HVAC Technician", patterns: [/\bhvac\b/i] },
  { label: "Truck Driver", patterns: [/\btruck driver\b/i, /\bcdl driver\b/i] },
  { label: "Farmer", patterns: [/\bfarmer\b/i, /\bagriculture\b/i] },
  { label: "Bartender", patterns: [/\bbartender\b/i, /\bbarista\b/i] },
  { label: "Architect (Building)", patterns: [/\bbuilding architect\b/i, /\blicensed architect\b/i] },
  { label: "Paramedic / EMT", patterns: [/\bparamedic\b/i, /\bemt\b/i] },
  { label: "Pharmacist", patterns: [/\bpharmacist\b/i] },
  { label: "Physical Therapist", patterns: [/\bphysical therapist\b/i] },
  { label: "Veterinarian", patterns: [/\bveterinarian\b/i, /\bvet tech\b/i] },
  { label: "Roofer / Mason", patterns: [/\broofer\b/i, /\bmason\b/i, /\bbricklayer\b/i] },
  { label: "Locksmith", patterns: [/\blocksmith\b/i] },
  { label: "Landscaper", patterns: [/\blandscaper\b/i, /\bgardener\b/i] },
];

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    id: "ai-ml-engineer",
    label: "AI / ML Engineer",
    benchmark: true,
    aliases: [
      "ai engineer",
      "ml engineer",
      "ai / ml engineer",
      "machine learning engineer",
      "llm engineer",
      "applied ai",
      "ai researcher",
      "research scientist ai",
      "genai engineer",
    ],
    titleInclude: [
      /\b(ai|ml|llm|genai|mlops|agentic|machine learning|deep learning|applied ai|research scientist|research engineer|nlp|computer vision|inference|post-training|pre-training|alignment)\b/i,
    ],
    titleExclude: [
      /\b(recruiter|recruiting|sales|account executive|counsel|legal|marketing|communications|event|facilities|admin|clinical|biolog\w*|chemist\w*|wet lab|pharma\w*|genomic\w*|wheel|chassis|automotive|optical|materials|battery|customer success|business development|enablement|product manager)\b/i,
    ],
  },
  {
    id: "software-engineer",
    label: "Software Engineer",
    benchmark: true,
    aliases: [
      "software engineer",
      "swe",
      "software developer",
      "programmer",
      "coder",
      "full stack",
      "fullstack",
      "full-stack engineer",
      "engineer",
    ],
    titleInclude: [
      /\b(software engineer|software developer|\bswe\b|product engineer|founding engineer|cloud engineer|full[- ]?stack|frontend|front[- ]?end|backend|back[- ]?end|systems engineer|platform engineer|infrastructure engineer|application engineer|embedded software|firmware engineer|mobile engineer|ios engineer|android engineer)\b/i,
    ],
    titleExclude: [
      /\b(sales engineer|solutions engineer|customer engineer|support engineer|field engineer|mechanical|propulsion|avionics|aerospace|structural|thermal|hvac|electrical|civil|manufacturing|industrial|chemical|biomedical)\b/i,
    ],
  },
  {
    id: "frontend-engineer",
    label: "Frontend Engineer",
    benchmark: true,
    aliases: [
      "frontend",
      "front end",
      "front-end",
      "frontend engineer",
      "frontend developer",
      "react dev",
      "react developer",
      "react engineer",
      "ui engineer",
      "web developer",
    ],
    titleInclude: [
      /\b(front[- ]?end|ui engineer|ui developer|design engineer|client[- ]?side engineer|web engineer|web developer|ui\/ux engineer|(?:react|vue|angular|next\.?js|typescript|javascript)\s+(?:engineer|developer))\b/i,
    ],
    titleExclude: [
      /\b(mechanical|rf\b|radar|propulsion|avionics|electrical|hardware|structural|thermal|pcb|cad|tool|industrial|asic|chip|silicon|manufacturing|aerospace|satellite)\b/i,
    ],
  },
  {
    id: "backend-engineer",
    label: "Backend Engineer",
    benchmark: true,
    aliases: [
      "backend",
      "back end",
      "back-end",
      "backend engineer",
      "backend developer",
      "api engineer",
      "distributed systems engineer",
    ],
    titleInclude: [
      /\b(back[- ]?end|distributed systems|core infrastructure|api engineer|server engineer|storage engineer|database engineer)\b/i,
    ],
  },
  {
    id: "junior-software-engineer",
    label: "Junior Software Engineer",
    benchmark: true,
    aliases: [
      "junior engineer",
      "junior software engineer",
      "junior developer",
      "entry level software engineer",
      "new grad software engineer",
      "new grad engineer",
      "software intern",
      "swe intern",
    ],
    titleInclude: [
      /\b(software|engineer|developer|full[- ]?stack|front[- ]?end|back[- ]?end|mobile|ios|android|ml|ai)\b/i,
    ],
    titleExclude: [
      /\b(sales|account|recruiter|legal|counsel|mechanical|propulsion|avionics|manufacturing|technician|facilities|civil|structural|thermal)\b/i,
    ],
    requireJunior: true,
  },
  {
    id: "product-designer",
    label: "Product Designer",
    benchmark: true,
    aliases: [
      "product designer",
      "ui/ux",
      "ux designer",
      "ui designer",
      "ux/ui",
      "interaction designer",
      "design systems designer",
      "designer",
    ],
    titleInclude: [
      /\b(product design(?:er)?|ux design(?:er)?|ui design(?:er)?|ui\/ux|ux\/ui|interaction design(?:er)?|design systems|principal designer|founding designer|experience designer|web designer|mobile designer|staff designer|senior designer|lead designer|brand designer|visual designer)\b/i,
    ],
    titleExclude: [
      /\b(mechanical|hardware|electrical|pcb|cad|asic|chip|thermal|structural|propulsion|avionics|tool design|manufacturing|interior|facilities|design engineer|industrial|fashion|apparel|packaging|landscape|lighting|architectural|level design)\b/i,
    ],
  },
  {
    id: "ux-researcher",
    label: "UX Researcher",
    benchmark: true,
    aliases: [
      "ux researcher",
      "user researcher",
      "design researcher",
      "ux research",
      "user research",
    ],
    titleInclude: [
      /\b(ux research(?:er)?|user research(?:er)?|design research(?:er)?|mixed methods research(?:er)?|qualitative research(?:er)?)\b/i,
    ],
  },
  {
    id: "motion-video-editor",
    label: "Motion / Video Editor",
    benchmark: true,
    aliases: [
      "video editor",
      "motion designer",
      "motion / video editor",
      "motion graphics",
      "video producer",
      "creative producer",
      "3d artist",
      "animator",
    ],
    titleInclude: [
      /\b(video editor|motion design(?:er)?|motion artist|motion graphics|video producer|video specialist|videographer|film editor|post[- ]?production|multimedia producer|creative producer|animator|3d artist|3d generalist|3d modeler|vfx artist|colorist|cinematographer)\b/i,
    ],
    titleExclude: [
      /\b(codec|streaming engineer|surveillance|security camera|infrastructure|sdk)\b/i,
    ],
  },
  {
    id: "copywriter-content",
    label: "Copywriter / Content Writer",
    benchmark: true,
    aliases: [
      "copywriter",
      "content writer",
      "copywriter / content writer",
      "ux writer",
      "content designer",
      "technical writer",
      "editorial",
      "writer",
    ],
    titleInclude: [
      /\b(copywriter|copy editor|content writer|content design(?:er)?|content marketing|seo writer|ghostwriter|documentation writer|managing editor|ux writer|technical writer|editorial|content strategist|brand writer|speechwriter|communications writer)\b/i,
    ],
    titleExclude: [/\b(video editor|film editor|photo editor)\b/i],
  },
  {
    id: "product-manager",
    label: "Product Manager",
    benchmark: true,
    aliases: [
      "pm",
      "product manager",
      "technical product manager",
      "group product manager",
      "product lead",
      "head of product",
    ],
    titleInclude: [
      /\b(product manager|product management|group pm|principal pm|staff pm|head of product|vp,? product)\b/i,
    ],
    titleExclude: [/\b(product marketing)\b/i],
  },
  {
    id: "data-analyst",
    label: "Data Analyst",
    benchmark: true,
    aliases: [
      "data analyst",
      "business analyst",
      "analytics engineer",
      "product analyst",
      "bi analyst",
      "business intelligence",
    ],
    titleInclude: [
      /\b(data analyst|product analyst|analytics engineer|business analyst|bi analyst|business intelligence|marketing analyst|growth analyst|operations analyst)\b/i,
    ],
  },
  {
    id: "data-scientist",
    label: "Data Scientist",
    benchmark: true,
    aliases: [
      "data scientist",
      "data science",
      "decision scientist",
      "quantitative researcher",
    ],
    titleInclude: [
      /\b(data scientist|data science|decision scientist|applied scientist|quantitative researcher)\b/i,
    ],
  },
  {
    id: "qa-test-engineer",
    label: "QA / Test Engineer",
    benchmark: true,
    aliases: [
      "qa",
      "qa engineer",
      "qa / test engineer",
      "quality assurance",
      "sdet",
      "test engineer",
      "software test engineer",
      "automation tester",
    ],
    titleInclude: [
      /\b(qa\b|quality assurance|sdet|software test|software quality|test automation|qa automation|qa engineer|qa analyst)\b/i,
    ],
    titleExclude: [
      /\b(propulsion|avionics|rocket|starship|falcon|dragon|flight|hardware|supplier quality|manufacturing quality|weld|ndt|build reliability|mechanical|electrical)\b/i,
    ],
  },
  {
    id: "devops-sre",
    label: "DevOps / SRE",
    benchmark: true,
    aliases: [
      "devops",
      "sre",
      "devops / sre",
      "site reliability",
      "site reliability engineer",
      "cloud engineer",
      "infrastructure engineer",
      "platform engineer",
    ],
    titleInclude: [
      /\b(devops|site reliability|\bsre\b|cloud infrastructure|infrastructure engineer|platform engineer|release engineer|production engineer|kubernetes)\b/i,
    ],
  },
  {
    id: "security-engineer",
    label: "Security Engineer",
    benchmark: true,
    aliases: [
      "cybersecurity",
      "security engineer",
      "infosec",
      "appsec",
      "application security",
      "security analyst",
      "soc analyst",
      "penetration tester",
    ],
    titleInclude: [
      /\b(security engineer|cybersecurity|infosec|application security|appsec|cloud security|product security|detection and response|threat intelligence|red team|security architect|security analyst|ciso)\b/i,
    ],
    titleExclude: [/\b(physical security|security officer|security guard|facility security)\b/i],
  },
  {
    id: "customer-support",
    label: "Customer Support",
    benchmark: true,
    aliases: [
      "customer support",
      "support",
      "technical support",
      "support specialist",
      "customer service",
      "customer success",
      "support engineer",
    ],
    titleInclude: [
      /\b(customer support|technical support|support engineer|support specialist|customer service|customer care|customer experience|customer success|help desk|service desk)\b/i,
    ],
  },
  {
    id: "recruiter-talent",
    label: "Recruiter / Talent",
    benchmark: true,
    aliases: [
      "recruiter",
      "recruiter / talent",
      "technical recruiter",
      "talent acquisition",
      "sourcer",
      "recruiting coordinator",
      "hr",
    ],
    titleInclude: [
      /\b(recruiter|recruiting|talent acquisition|talent partner|sourcer|sourcing specialist|university recruiting)\b/i,
    ],
  },
  {
    id: "marketing-manager",
    label: "Marketing Manager",
    benchmark: true,
    aliases: [
      "marketing",
      "marketing manager",
      "growth marketing",
      "product marketing",
      "demand gen",
      "brand marketing",
      "social media manager",
    ],
    titleInclude: [
      /\b(marketing|demand gen|demand generation|growth marketer|product marketing|performance marketing|content marketing|digital marketing|seo manager|sem manager|paid media|paid social|head of growth|field marketing|brand manager|social media manager|lifecycle marketing|partner marketing)\b/i,
    ],
    titleExclude: [/\b(marketing engineer|martech engineer)\b/i],
  },
  {
    id: "account-executive-sales",
    label: "Account Executive / Sales",
    benchmark: true,
    aliases: [
      "sales",
      "account executive",
      "account executive / sales",
      "ae",
      "sdr",
      "bdr",
      "sales rep",
      "enterprise sales",
      "sales development",
    ],
    titleInclude: [
      /\b(account executive|sales development|business development representative|\bsdr\b|\bbdr\b|sales representative|sales executive|inside sales|outside sales|field sales|strategic accounts|enterprise sales|commercial sales|account manager|regional sales|sales director|head of sales|vp,? sales|sales manager|territory manager)\b/i,
    ],
    titleExclude: [/\b(sales engineer|solutions engineer|sales operations|revops)\b/i],
  },
  // Extra popular non-benchmark roles for rich user queries
  {
    id: "ios-mobile-engineer",
    label: "iOS / Mobile Engineer",
    aliases: ["ios", "ios engineer", "android", "android engineer", "mobile engineer", "mobile developer", "react native"],
    titleInclude: [/\b(ios|android|mobile engineer|mobile developer|react native|swift|kotlin)\b/i],
  },
  {
    id: "mechanical-engineer",
    label: "Mechanical Engineer",
    aliases: ["mechanical engineer", "mechanical", "hardware engineer", "aerospace engineer", "robotics engineer"],
    titleInclude: [/\b(mechanical engineer|hardware engineer|aerospace engineer|robotics engineer|propulsion engineer|structural engineer|thermal engineer)\b/i],
  },
  {
    id: "solutions-engineer",
    label: "Solutions / Sales Engineer",
    aliases: ["solutions engineer", "sales engineer", "solutions architect", "forward deployed engineer", "fde"],
    titleInclude: [/\b(solutions engineer|sales engineer|solutions architect|forward deployed|customer engineer|pre-sales)\b/i],
  },
  {
    id: "data-engineer",
    label: "Data Engineer",
    aliases: ["data engineer", "data platform engineer", "etl engineer"],
    titleInclude: [/\b(data engineer|data platform|data infrastructure|etl engineer)\b/i],
  },
  {
    id: "finance-accounting",
    label: "Finance / Accounting",
    aliases: ["finance", "accountant", "fp&a", "financial analyst", "controller", "tax"],
    titleInclude: [/\b(accountant|accounting|fp&a|financial analyst|finance manager|controller|payroll|tax manager|treasury|audit)\b/i],
  },
  {
    id: "legal-counsel",
    label: "Legal / Counsel",
    aliases: ["lawyer", "attorney", "legal", "counsel", "paralegal", "privacy counsel"],
    titleInclude: [/\b(counsel|attorney|lawyer|paralegal|legal ops|legal operations|compliance manager|privacy)\b/i],
  },
  {
    id: "program-project-manager",
    label: "Program / Project Manager",
    aliases: ["tpm", "technical program manager", "program manager", "project manager", "scrum master"],
    titleInclude: [/\b(program manager|project manager|\btpm\b|scrum master|delivery manager)\b/i],
  },
  {
    id: "operations-supply-chain",
    label: "Operations / Supply Chain",
    aliases: ["operations", "bizops", "business operations", "revops", "revenue operations", "supply chain", "logistics"],
    titleInclude: [/\b(business operations|bizops|revenue operations|revops|sales operations|supply chain|logistics|operations manager|strategy & operations)\b/i],
  },
  {
    id: "executive-assistant",
    label: "Executive Assistant / Admin",
    aliases: ["executive assistant", "ea", "admin assistant", "office manager", "workplace"],
    titleInclude: [/\b(executive assistant|administrative assistant|office manager|workplace coordinator)\b/i],
  },
  {
    id: "it-systems-admin",
    label: "IT / Systems Admin",
    aliases: ["it support", "it engineer", "sysadmin", "systems administrator", "helpdesk", "desktop support"],
    titleInclude: [/\b(it engineer|it support|it specialist|systems administrator|sysadmin|corporate it|endpoint engineer|enterprise it)\b/i],
  },
  {
    id: "social-community",
    label: "Social Media / Community",
    aliases: ["social media", "community manager", "developer advocate", "devrel", "developer relations"],
    titleInclude: [/\b(community manager|social media|developer advocate|developer relations|devrel|creator partnerships)\b/i],
  },
];

export const BENCHMARK_QUERIES: string[] = [
  "AI / ML Engineer",
  "Software Engineer",
  "Frontend Engineer",
  "Backend Engineer",
  "Junior Software Engineer",
  "Product Designer",
  "UX Researcher",
  "Motion / Video Editor",
  "Copywriter / Content Writer",
  "Product Manager",
  "Data Analyst",
  "Data Scientist",
  "QA / Test Engineer",
  "DevOps / SRE",
  "Security Engineer",
  "Customer Support",
  "Recruiter / Talent",
  "Marketing Manager",
  "Account Executive / Sales",
  "Plumber",
];

export function normalizeQuery(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9+/&\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectPhysicalTrade(query: string): string | null {
  const clean = normalizeQuery(query);
  for (const trade of PHYSICAL_TRADES) {
    if (trade.patterns.some((p) => p.test(clean))) {
      return trade.label;
    }
  }
  return null;
}

export function resolveRoleDefinition(query: string): RoleDefinition | null {
  const clean = normalizeQuery(query);
  if (!clean) return null;

  // 1. Exact id, alias, or label match
  for (const def of ROLE_DEFINITIONS) {
    if (def.id === clean) return def;
    if (normalizeQuery(def.label) === clean) return def;
    if (def.aliases.some((alias) => normalizeQuery(alias) === clean)) {
      return def;
    }
  }

  // 2. Partial alias containment (prefer longest matching alias)
  let best: { def: RoleDefinition; len: number } | null = null;
  for (const def of ROLE_DEFINITIONS) {
    for (const alias of [def.label, ...def.aliases]) {
      const normAlias = normalizeQuery(alias);
      if (normAlias.length < 3) continue;
      if (clean.includes(normAlias) || normAlias.includes(clean)) {
        if (!best || normAlias.length > best.len) {
          best = { def, len: normAlias.length };
        }
      }
    }
  }
  return best ? best.def : null;
}

export function matchesRoleDefinition(
  job: IndexedJob,
  def: RoleDefinition,
): boolean {
  if (def.requireJunior && job.seniority !== "junior") {
    return false;
  }
  const title = job.title;
  if (def.titleExclude && def.titleExclude.some((rx) => rx.test(title))) {
    return false;
  }
  return def.titleInclude.some((rx) => rx.test(title));
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "in",
  "for",
  "to",
  "at",
  "with",
  "job",
  "jobs",
  "role",
  "roles",
  "position",
  "career",
]);

export function fuzzyMatchJob(job: IndexedJob, rawQuery: string): boolean {
  const clean = normalizeQuery(rawQuery);
  if (!clean) return false;
  const titleLower = job.title.toLowerCase();
  const deptLower = job.department.toLowerCase();

  // Direct phrase hit in title
  if (titleLower.includes(clean)) {
    return true;
  }

  const tokens = clean
    .split(/[\s/-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  if (tokens.length === 0) return false;

  // Every meaningful token must appear as a word-start match in title (or title + dept for multi-word queries)
  const haystack = tokens.length === 1 ? titleLower : `${titleLower} ${deptLower}`;
  return tokens.every((tok) => {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}`, "i").test(haystack);
  });
}
