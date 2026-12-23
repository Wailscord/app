import type { UserSettingsResult } from "@/platform/native";
import { getCurrentUserId } from "../user";
import { useUserSettingsStore, type ProtoJSON } from "../userSettings";

export async function acceptSettingsPatch(accountId: string, patch: ProtoJSON): Promise<UserSettingsResult<ProtoJSON>> {
  await Promise.resolve();
  if (accountId !== getCurrentUserId()) throw new DOMException("The Discord session changed", "AbortError");
  const settings = { ...useUserSettingsStore.getState().settings };
  for (const [section, fields] of Object.entries(patch)) settings[section] = { ...(settings[section] as object), ...(fields as object) };
  return { settings };
}
