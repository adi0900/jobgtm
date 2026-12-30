import React from "react";
import initialState from "./data/initial-state.json";
import {
  HiringOrCookedApp,
  type AppMeta,
} from "./components/HiringOrCookedApp";
import type { BoardDirectoryRow } from "./components/BoardDirectory";
import type { RoleAnalysisResult, SampleJobItem } from "./lib/analyzer";

interface InitialStateData {
  meta: AppMeta;
  boards: BoardDirectoryRow[];
  globalAnalysis: RoleAnalysisResult;
  initialLiveFeed: SampleJobItem[];
  leaderboard: RoleAnalysisResult[];
  presetAliases: Record<string, string>;
}

const data = initialState as unknown as InitialStateData;

export default function App() {
  return (
    <HiringOrCookedApp
      globalAnalysis={data.globalAnalysis}
      initialLiveFeed={data.initialLiveFeed}
      initialLeaderboard={data.leaderboard}
      presetAliases={data.presetAliases || {}}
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
