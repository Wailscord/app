import { create } from "zustand";
import { getGuildExperimentBucket, getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { isJoinedGuild, useGuildStore } from "@/stores/guild";
import { murmurhash3 } from "@/utils/murmurhash";
import { useAudio } from "../media";
import type { DrawingTool } from "./channel";

const user = murmurhash3("2026-11-stream-drawing");
const guild = murmurhash3("2026-11-stream-drawing-guild");

export function useDrawingSetting(visible = true) {
  const select = () => {
    if (!visible) return false;
    if (getUserExperimentBucket(user) === 1) return true;
    for (const id of useGuildStore.getState().guilds.keys()) {
      if (getGuildExperimentBucket(id, guild) === 1 && isJoinedGuild(id)) return true;
    }
    return false;
  };
  useExperimentStore(select);
  return useGuildStore(select);
}

export function setStreamDrawing(streamDrawingEnabled: boolean) {
  useAudio.setState({ streamDrawingEnabled });
}

interface Tools extends Omit<DrawingTool, "color"> {
  color?: number;
  active?: object;
}
export const useDrawingTools = create<Tools>(() => ({ tool: "pencil" }));

export function resetDrawingTools() {
  useDrawingTools.setState(useDrawingTools.getInitialState(), true);
}
