import React from "react";
import initialState from "./data/initial-state.json";
import { HiringOrCookedApp } from "./components/HiringOrCookedApp";
import type { RoleAnalysisResult } from "./lib/analyzer";
import type { AtsSourceSummary } from "./lib/greenhouse";

interface InitialStateData {
  meta: {
    fetchedAtUtc: string;
    fetchedAtEt: string;
    totalBoards: number;
    totalJobs: number;
    sources: AtsSourceSummary[];
  };
  boards: Array<{ token: string; company: string; count: number }>;
  initialAnalysis: RoleAnalysisResult;
  leaderboard: RoleAnalysisResult[];
  presets: Record<string, RoleAnalysisResult>;
}

const data = initialState as unknown as InitialStateData;

export default function App() {
  return (
    <HiringOrCookedApp
      initialAnalysis={data.initialAnalysis}
      initialLeaderboard={data.leaderboard}
      initialPresets={data.presets}
      initialCommunity={{
        totalChecks: 0,
        checksByRole: {},
        recentChecks: [],
      }}
      meta={data.meta}
      boards={data.boards}
    />
  );
}
