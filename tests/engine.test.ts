import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cleanDescription,
  classifySeniority,
  detectAiSignals,
  extractSkills,
  normalizeGreenhouseJob,
} from "../src/lib/greenhouse.ts";
import { normalizeAshbyJob } from "../src/lib/sources/ashby.ts";
import { normalizeLeverJob } from "../src/lib/sources/lever.ts";
import { normalizeSmartRecruitersJob } from "../src/lib/sources/smartrecruiters.ts";
import type { LiveJobsIndex } from "../src/lib/greenhouse.ts";
import { analyzeRole, buildBenchmarkLeaderboard } from "../src/lib/analyzer.ts";
import { BENCHMARK_QUERIES, detectPhysicalTrade } from "../src/lib/taxonomy.ts";

describe("Greenhouse HTML cleaner & AI regex hygiene", () => {
  it("decodes double-encoded HTML entities and strips tags cleanly", () => {
    const raw =
      "&lt;div&gt;&lt;p&gt;Build &lt;strong&gt;LLM&lt;/strong&gt; pipelines &amp;amp; APIs.&lt;/p&gt;&lt;/div&gt;";
    const cleaned = cleanDescription(raw);
    assert.equal(cleaned, "Build LLM pipelines & APIs.");
  });

  it("never triggers false-positive AI hits on everyday substring words", () => {
    const trapWords = [
      "Maintain daily retail email workflows with high attention to detail.",
      "Review paid claims across our main domain and train new coordinators.",
      "Contact jobs@scale.ai or visit https://together.ai/careers for details.",
      "Handle air freight, chain logistics, and fair compensation guidelines.",
    ];
    for (const sentence of trapWords) {
      const res = detectAiSignals("Operations Coordinator", sentence);
      assert.equal(
        res.aiRequired,
        false,
        `Expected aiRequired=false for: "${sentence}", got terms: ${res.aiTerms.join(", ")}`,
      );
      assert.deepEqual(res.aiTerms, []);
    }
  });

  it("detects genuine AI/LLM/agent/tooling mentions accurately", () => {
    const res = detectAiSignals(
      "Senior Frontend Engineer",
      "Ship AI-powered product surfaces using TypeScript, Cursor, Claude, and agentic workflows with LLMs.",
    );
    assert.equal(res.aiRequired, true);
    assert.ok(res.aiTerms.includes("AI"));
    assert.ok(res.aiTerms.includes("Cursor"));
    assert.ok(res.aiTerms.includes("Claude"));
    assert.ok(res.aiTerms.includes("Agentic"));
    assert.ok(res.aiTerms.includes("LLM"));
  });
});

describe("Seniority & skill extraction", () => {
  it("classifies seniority tiers without inflating IC manager or associate titles", () => {
    assert.equal(classifySeniority("VP of Engineering"), "exec");
    assert.equal(classifySeniority("Director of Product"), "exec");
    assert.equal(classifySeniority("Associate Product Manager"), "junior");
    assert.equal(classifySeniority("Product Manager"), "mid");
    assert.equal(classifySeniority("Marketing Manager"), "mid");
    assert.equal(classifySeniority("Account Manager"), "mid");
    assert.equal(classifySeniority("Senior Product Manager"), "senior");
    assert.equal(classifySeniority("Engineering Manager"), "staff_lead");
    assert.equal(classifySeniority("Design Manager"), "staff_lead");
    assert.equal(classifySeniority("Group Product Manager"), "staff_lead");
    assert.equal(classifySeniority("Staff Software Engineer"), "staff_lead");
    assert.equal(classifySeniority("Senior Product Designer"), "senior");
    assert.equal(classifySeniority("Software Engineer III"), "senior");
    assert.equal(classifySeniority("Junior Software Engineer"), "junior");
    assert.equal(classifySeniority("New Grad Software Engineer"), "junior");
    assert.equal(classifySeniority("Software Engineering Intern"), "junior");
    assert.equal(classifySeniority("Software Engineer II"), "mid");
    assert.equal(classifySeniority("Software Engineer"), "unspecified");
  });

  it("extracts curated skills from title + description", () => {
    const skills = extractSkills(
      "Frontend Engineer",
      "Experience with TypeScript, React, Next.js, Figma, and Playwright.",
    );
    assert.ok(skills.includes("TypeScript"));
    assert.ok(skills.includes("React"));
    assert.ok(skills.includes("Next.js"));
    assert.ok(skills.includes("Figma"));
    assert.ok(skills.includes("Playwright / Cypress"));
  });
});

describe("Role analyzer & physical trade detector", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const mockIndex: LiveJobsIndex = {
    version: 1,
    fetchedAtUtc: now.toISOString(),
    fetchedAtEt: "Dec 30, 2026, 07:00 AM EST",
    totalBoards: 55,
    successfulBoards: 55,
    totalJobs: 2,
    sources: [{ id: "greenhouse", label: "Greenhouse", boards: 55, jobs: 2 }],
    boards: [],
    jobs: [
      normalizeGreenhouseJob(
        {
          id: 101,
          title: "Senior Frontend Engineer",
          absolute_url: "https://boards.greenhouse.io/vercel/jobs/101",
          content: "<p>Build React and TypeScript interfaces with AI tools and Cursor.</p>",
          updated_at: "2026-12-29T12:00:00Z",
          location: { name: "Remote - US" },
          departments: [{ name: "Engineering" }],
        },
        "Vercel",
        "vercel",
      ),
      normalizeGreenhouseJob(
        {
          id: 102,
          title: "Junior Software Engineer",
          absolute_url: "https://boards.greenhouse.io/stripe/jobs/102",
          content: "<p>Maintain payment APIs with Go and PostgreSQL. Email team for details.</p>",
          updated_at: "2026-12-28T12:00:00Z",
          location: { name: "San Francisco, CA" },
          departments: [{ name: "Engineering" }],
        },
        "Stripe",
        "stripe",
      ),
    ],
  };

  it("classifies physical hands-on trades as SAFE_PHYSICAL instead of COOKED", () => {
    assert.equal(detectPhysicalTrade("plumber"), "Plumber");
    assert.equal(detectPhysicalTrade("registered nurse"), "Nurse");
    const res = analyzeRole("Plumber", mockIndex, now);
    assert.equal(res.verdict, "SAFE_PHYSICAL");
    assert.equal(res.verdictLabel, "OFF THE RADAR · SAFE");
    assert.equal(res.openRoles, 0);
  });

  it("analyzes roles deterministically and builds 20-role benchmark leaderboard", () => {
    const fe = analyzeRole("react dev", mockIndex, now);
    assert.equal(fe.normalizedRole, "Frontend Engineer");
    assert.equal(fe.openRoles, 1);
    assert.equal(fe.aiRequiredPct, 100);
    assert.equal(fe.seniorPlusPct, 100);

    const jr = analyzeRole("junior engineer", mockIndex, now);
    assert.equal(jr.normalizedRole, "Junior Software Engineer");
    assert.equal(jr.openRoles, 1);
    assert.equal(jr.aiRequiredPct, 0);
    assert.equal(jr.juniorEntryPct, 100);

    const board = buildBenchmarkLeaderboard(mockIndex, now);
    assert.equal(board.length, BENCHMARK_QUERIES.length);
  });

  it("excludes aerospace/mechanical hardware design engineers from Frontend Engineer", () => {
    const hardwareIndex: LiveJobsIndex = {
      ...mockIndex,
      totalJobs: 2,
      jobs: [
        normalizeGreenhouseJob(
          {
            id: 201,
            title: "Mechanical Design Engineer",
            absolute_url: "https://boards.greenhouse.io/rocketlab/jobs/201",
            content: "<p>Design propulsion brackets.</p>",
            updated_at: "2026-12-29T12:00:00Z",
          },
          "Rocket Lab",
          "rocketlab",
        ),
        normalizeGreenhouseJob(
          {
            id: 202,
            title: "RF Radar Design Engineer I",
            absolute_url: "https://boards.greenhouse.io/rocketlab/jobs/202",
            content: "<p>Design RF antennas.</p>",
            updated_at: "2026-12-29T12:00:00Z",
          },
          "Rocket Lab",
          "rocketlab",
        ),
      ],
    };
    const fe = analyzeRole("Frontend Engineer", hardwareIndex, now);
    assert.equal(fe.openRoles, 0);
  });
});

describe("Multi-ATS normalizers (Ashby, Lever, SmartRecruiters)", () => {
  it("normalizes Ashby job postings with plain/HTML descriptions and AI signals", () => {
    const job = normalizeAshbyJob(
      {
        id: "ash-1",
        title: "Staff Product Designer",
        location: "San Francisco, CA",
        department: "Design",
        publishedAt: "2026-12-28T15:00:00Z",
        jobUrl: "https://jobs.ashbyhq.com/openai/ash-1",
        descriptionPlain: "Design Figma systems for LLM and agentic workflows.",
      },
      "OpenAI",
      "openai",
    );
    assert.equal(job.ats, "Ashby");
    assert.equal(job.company, "OpenAI");
    assert.equal(job.seniority, "staff_lead");
    assert.equal(job.aiRequired, true);
    assert.ok(job.skills.includes("Figma"));
  });

  it("normalizes Lever postings combining description and lists[] sections", () => {
    const job = normalizeLeverJob(
      {
        id: "lev-1",
        text: "Forward Deployed Software Engineer",
        hostedUrl: "https://jobs.lever.co/palantir/lev-1",
        createdAt: Date.parse("2026-12-27T12:00:00Z"),
        categories: { location: "New York, NY", team: "Engineering" },
        descriptionPlain: "Ship TypeScript and Python systems.",
        lists: [{ text: "Requirements", content: "<li>Build AI agent pipelines</li>" }],
      },
      "Palantir",
      "palantir",
    );
    assert.equal(job.ats, "Lever");
    assert.equal(job.company, "Palantir");
    assert.equal(job.aiRequired, true);
    assert.ok(job.skills.includes("TypeScript"));
    assert.ok(job.skills.includes("Python"));
    assert.equal(job.updatedAt, "2026-12-27T12:00:00.000Z");
  });

  it("normalizes SmartRecruiters postings with jobAd.sections and clean false-positive hygiene", () => {
    const job = normalizeSmartRecruitersJob(
      {
        id: "sr-1",
        name: "Product Manager",
        releasedDate: "2026-12-26T10:00:00Z",
        location: { city: "Sydney", country: "au" },
        department: { label: "Product" },
      },
      {
        id: "sr-1",
        name: "Product Manager",
        postingUrl: "https://jobs.smartrecruiters.com/Canva/sr-1",
        jobAd: {
          sections: {
            jobDescription: {
              text: "<p>Maintain daily retail email workflows with high attention to detail.</p>",
            },
            qualifications: {
              text: "<p>SQL and A/B testing experience.</p>",
            },
          },
        },
      },
      "Canva",
      "Canva",
    );
    assert.equal(job.ats, "SmartRecruiters");
    assert.equal(job.company, "Canva");
    assert.equal(job.seniority, "mid");
    assert.equal(job.aiRequired, false);
    assert.equal(job.location, "Sydney, AU");
    assert.ok(job.skills.includes("SQL"));
  });
});
