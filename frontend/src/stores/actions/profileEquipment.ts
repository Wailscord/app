import type { Member, User } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { on } from "../dispatcher";
import { getCurrentUser, getCurrentUserId } from "../user";
import { fetchUserProfile } from "./misc";
import type { PrivatePanelSession } from "./privatePanelSession";
import { canWearPremium, fetchOwnedWearables, type Wearable } from "./profileInventory";
import { profileSelection, wearFields, type WearChanges } from "./profileSelection";

let revision = 0;
on<{ user: { id: string } }>("USER_PROFILE_UPDATE", ({ user }) => { if (user.id === getCurrentUserId()) revision++; });

export function identitySelection(identity: Record<string, unknown>, changes: WearChanges, guildId?: string) {
  const { decorationSkuId, nameplateSkuId } = changes;
  if (decorationSkuId !== undefined) identity.avatar_decoration_sku_id = decorationSkuId;
  if (nameplateSkuId !== undefined) {
    if (guildId) identity.collectibles = { nameplate: nameplateSkuId === null ? null : { sku_id: nameplateSkuId } };
    else identity.nameplate_sku_id = nameplateSkuId;
  }
}

type Identity = Pick<User | Member, "avatar_decoration_data" | "collectibles">;

export function sameEquipment(before: Identity, after: Identity, change: WearChanges) {
  function matches(previous: string | undefined, current: string | undefined, expected: string | null | undefined) {
    return expected === undefined || previous === current || (current ?? null) === expected;
  }
  return matches(before.avatar_decoration_data?.sku_id, after.avatar_decoration_data?.sku_id, change.decorationSkuId) &&
    matches(before.collectibles?.nameplate?.sku_id, after.collectibles?.nameplate?.sku_id, change.nameplateSkuId);
}

export function confirmedEquipment(current: Identity, result: Identity, changes: WearChanges) {
  const fields: Identity = {};
  if (changes.decorationSkuId !== undefined) {
    const data = result.avatar_decoration_data;
    if (data === undefined || (data === null ? changes.decorationSkuId !== null :
      data.sku_id !== changes.decorationSkuId || typeof data.asset !== "string" || !data.asset)) throw new Error(t("4sILBU"));
    fields.avatar_decoration_data = data;
  }
  if (changes.nameplateSkuId !== undefined) {
    const plate = result.collectibles?.nameplate;
    if (result.collectibles === undefined || Array.isArray(result.collectibles) ||
      result.collectibles !== null && typeof result.collectibles !== "object" ||
      (plate == null ? changes.nameplateSkuId !== null : plate.sku_id !== changes.nameplateSkuId)) throw new Error(t("4sILBU"));
    fields.collectibles = { ...current.collectibles, nameplate: plate ?? undefined };
  }
  return fields;
}

export async function prepareEquipment(session: PrivatePanelSession, changes: WearChanges, guildId?: string) {
  const grants = new Map<string, number>();
  for (const [type, key] of wearFields.entries()) {
    const id = changes[key];
    if (id == null) continue;
    if (!snowflake(id) || grants.has(id)) throw new Error(t("4sILBU"));
    grants.set(id, type);
  }
  const readProfile = changes.effectSkuId !== undefined || changes.frameSkuId !== undefined;
  const original = revision;
  const [inventory, profile] = await Promise.all([
    grants.size ? fetchOwnedWearables(session) : [],
    readProfile ? fetchUserProfile(session.account, { guildId }) : undefined,
  ]);
  session.assertCurrent();
  const required: Wearable[] = [];
  for (const [id, type] of grants) {
    const grant = inventory.find(({ item, owned }) => owned && item.sku_id === id && item.type === type);
    if (!grant) throw new Error(t("4sILBU"));
    required.push(grant);
  }
  const scope = guildId ? profile?.guild_member_profile : profile?.user_profile;
  if (readProfile && (profile?.private || !scope || (scope.guild_id ?? undefined) !== guildId ||
    scope.user_id != null && scope.user_id !== session.account)) throw new Error(t("4sILBU"));
  const selected = readProfile ? profileSelection(scope, changes) : undefined;
  function beforeWrite() {
    const user = getCurrentUser();
    if (!user || readProfile && original !== revision || required.some((item) => item.expires <= Date.now() || item.premium && !canWearPremium(user))) {
      throw new Error(t("4sILBU"));
    }
  }
  return { selected, beforeWrite };
}
