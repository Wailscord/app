import type { GameAsset } from "@/discord/games";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { getGuild } from "../guild";
import { canCreateAt, supportsCreation, type StoreChannelSelection } from "./channelCreation";
import { privatePanelSession } from "./privatePanelSession";

interface Choice { id: string; name: string }
interface Application extends Choice { guild_id?: string }
interface SKU extends Choice { application_id: string }
interface Branch { id: string; name?: string | null }
export interface InviteGame extends Choice { icon?: GameAsset }
interface StoreRow { value: string; label: string }
export interface ChannelProducts {
  skus: StoreRow[];
  branches: StoreRow[];
  select(skuId: string, branchId: string | null): StoreChannelSelection;
}
export interface ChannelApplications {
  rows: StoreRow[];
  load(applicationId: string): Promise<ChannelProducts>;
}

export async function channelInviteGames(guildId: string, parentId: string | null, query: string, mounted: () => boolean) {
  const session = privatePanelSession(() => {
    const guild = getGuild(guildId);
    return mounted() && !!guild && canCreateAt(guildId, parentId) && supportsCreation(guild, ChannelType.GUILD_FORUM, true);
  });
  const rows = await session.request<InviteGame[] | null>("GET", "/games/autocomplete", undefined, { q: [query], filter_group: ["default"] });
  session.assertCurrent();
  return (rows ?? []).filter(row => snowflake(row.id) && row.name);
}

export async function storeChannelApplications(guildId: string, parentId: string | null, mounted: () => boolean): Promise<ChannelApplications> {
  const session = privatePanelSession(() => mounted() && canCreateAt(guildId, parentId) && !!getGuild(guildId)?.features.includes("COMMERCE"));
  const apps = await session.request<Application[]>("GET", `/guilds/${guildId}/applications`);
  session.assertCurrent();
  const rows = apps.filter(app => snowflake(app.id) && app.name && (app.guild_id == null || app.guild_id === guildId))
    .map(({ id, name }) => ({ value: id, label: name }));
  return { rows, async load(applicationId: string) {
    if (!rows.some(row => row.value === applicationId)) throw new Error(t("QwTRlN"));
    const [products, builds] = await Promise.all([
      session.request<SKU[]>("GET", `/applications/${applicationId}/skus`),
      session.request<Branch[]>("GET", `/applications/${applicationId}/branches`).catch(() => []),
    ]);
    session.assertCurrent();
    const skus = products.filter(sku => sku.application_id === applicationId && snowflake(sku.id) && sku.name)
      .map(({ id, name }) => ({ value: id, label: name }));
    const branches = builds.filter(branch => snowflake(branch.id))
      .map(({ id, name }) => ({ value: id, label: name ?? t(id === applicationId ? "AHqj6c" : "62f4nE") }));
    return { skus, branches, select(skuId: string, branchId: string | null): StoreChannelSelection {
      if (!skus.some(sku => sku.value === skuId) || branchId != null && !branches.some(branch => branch.value === branchId)) {
        throw new Error(t("QwTRlN"));
      }
      return { applicationId, skuId, branchId, assertCurrent(guild, parent) {
        session.assertCurrent();
        if (guildId !== guild || parentId !== parent || this.applicationId !== applicationId || this.skuId !== skuId || this.branchId !== branchId) {
          throw new Error(t("RW4lJz"));
        }
      } };
    } };
  } };
}
