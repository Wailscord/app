import { decodeSettingsProto, settingsProto } from "@/discord/proto";
import type { FamilyControlledSettings } from "./types";
import { type SensitiveMediaKind, sensitiveMediaValues } from "../settings/sensitiveMediaPolicy";

export function decodeFamilySettings(encoded: string | null): FamilyControlledSettings {
  const settings: FamilyControlledSettings = encoded == null ? {} : decodeSettingsProto(encoded);
  const limit = settings.safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit;
  if (limit) limit.amount ??= "0";
  return settings;
}
export function encodeFamilySettings(settings: FamilyControlledSettings): string {
  return settingsProto(settings);
}

export const familyMediaPolicy = { nsfwAllowed: false, teenDefaults: 0, ageGates: 0, managed: false } as const;

export function familyMediaValues(kind: SensitiveMediaKind, media: FamilyControlledSettings["textAndImages"]) {
  const raw = kind === "explicit" ? media?.explicitContentSettings : media?.goreContentSettings;
  const values = sensitiveMediaValues(kind, raw, media?.explicitContentFilter, familyMediaPolicy);
  values.servers = 2;
  return values;
}
