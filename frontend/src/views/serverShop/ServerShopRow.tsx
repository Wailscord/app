import { useEffect, useState } from "react";
import { Clickable, ContextMenu, cx, MenuItem, openContextMenu } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ShopIcon, SubscriptionIcon } from "@/icons";
import { channelPath, navigate, useRoute } from "@/router";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { DiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { useCan } from "@/stores/permission";
import { useCurrentUser } from "@/stores/user";
import { Permissions } from "@/utils";
import { copyText } from "@/views/menus/shared";
import { openGuildSettings } from "@/views/guilds/settings";
import { monetizationEnabled } from "../../utils/monetizationEnabled";
import { shopPreviewAvailable } from "./preview";
import { serverShopAllowed, serverShopFeatures } from "./data";

export function ServerShopRow({ guild }: { guild: Guild }) {
  const account = useCurrentUser()?.id;
  const generation = useLurkingStore((state) => state.generation);
  const connected = useLurkingStore((state) => state.connected);
  useDiscoveryContentDismissed(DiscoveryContent.SERVER_SHOP_PHANTOM_PREVIEW);
  const entry = useAccess(() => {
    if (!isJoinedGuild(guild.id) || !canViewGuildContent(guild.id) || !monetizationEnabled(guild)) return;
    const features = serverShopFeatures(guild);
    if (features.products || features.subscriptions) return "shop";
    if (guild.features.includes("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE")) return "role-subscriptions";
    if (shopPreviewAvailable(guild)) return "shop";
  });
  if (!entry || !account || !connected) return null;
  return <Entry key={`${account}:${guild.id}:${generation}:${entry}`} guild={guild} account={account} entry={entry} />;
}

function Entry({ guild, account, entry }: { guild: Guild; account: string; entry: string }) {
  const route = useRoute();
  const restricted = guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED");
  const [approved, setApproved] = useState<Guild>();
  useEffect(() => {
    if (!restricted) return;
    const controller = new AbortController();
    void serverShopAllowed(guild.id, account, controller.signal).then((allowed) => {
      if (!controller.signal.aborted) setApproved(allowed ? guild : undefined);
    });
    return () => controller.abort();
  }, [guild, account, restricted]);
  const manages = useCan(Permissions.ADMINISTRATOR, guild) && entry === "role-subscriptions";
  if (restricted && approved !== guild) return null;
  const menu = (close: () => void) => <ContextMenu aria-label={t("g3KvYF")} onClose={close}>
    {manages && <MenuItem id="role-subscription-settings" label={t("jMN5ZG")} action={() => openGuildSettings(guild.id, "subscriptions-tiers")} />}
    <MenuItem id="role-subscription-copy-link" label={t("WqhZss")} action={() => copyText(`https://discord.com${channelPath(guild.id, entry)}`)} />
  </ContextMenu>;
  const selected = (route.name === "server-shop" || route.name === "role-subscriptions") && route.guildId === guild.id;
  const Icon = entry === "shop" ? ShopIcon : SubscriptionIcon;
  return <li className="vc_containerDefault guilds-action">
    <div className={cx("ch_wrapper", selected && "ch_modeSelected")}>
      <Clickable className="ch_link" role="treeitem" aria-selected={selected} aria-current={selected ? "page" : undefined}
        onClick={() => navigate(channelPath(guild.id, entry))} onContextMenu={(event) => openContextMenu(event, menu)}>
        <div className="ch_linkTop"><Icon size="md" className="ch_icon" /><div className="ch_name">{t(entry === "shop" ? "al5EXL" : "KzCF/6")}</div></div>
      </Clickable>
    </div>
  </li>;
}
