import React from "react";
import initialState from "./data/initial-state.json";
import {
  HiringOrCookedApp,
  type AppMeta,
} from "./components/HiringOrCookedApp";
import type { BoardDirectoryRow } from "./components/BoardDirectory";
import type { RoleAnalysisResult } from "./lib/analyzer";

interface InitialStateData {
  meta: AppMeta;
  boards: BoardDirectoryRow[];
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
