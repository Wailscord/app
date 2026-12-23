import { defineStore, readJSON, touch, writeJSON } from "./core";

const key = "wailscord:forum-guides-hidden";
const useGuides = defineStore(() => ({ v: 0 }));

export const isForumGuideHidden = (channelId: string) => readJSON<string[]>(key, []).includes(channelId);

export const useForumGuideHidden = (channelId: string) => {
  useGuides((s) => s.v);
  return isForumGuideHidden(channelId);
};

export function setForumGuideHidden(channelId: string, hidden: boolean) {
  const rest = readJSON<string[]>(key, []).filter((id) => id !== channelId);
  writeJSON(key, hidden ? [...rest, channelId] : rest);
  touch(useGuides);
}
