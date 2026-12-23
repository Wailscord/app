import { Button, Heading, Text } from "@/components/common";
import { XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getGuild } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import "./roleEmojiUpsell.css";

const isSubscription = (role: { tags?: { subscription_listing_id?: unknown } | null }) => role.tags?.subscription_listing_id != null;

export function roleEmojiLock(emojiId: string, guildId: string, currentGuildId: string | null | undefined): "offer" | "locked" | undefined {
  const guild = getGuild(guildId);
  const roles = guild?.emojis.find((emoji) => emoji.id === emojiId)?.roles;
  if (!guild || !roles?.length) return;
  if (!guild.roles.some((role) => roles.includes(role.id) && isSubscription(role) && role.tags?.available_for_purchase !== undefined)) return;
  const owned = getMember(guildId, getCurrentUserId())?.roles ?? [];
  if (guild.roles.some((role) => roles.includes(role.id) && isSubscription(role) && owned.includes(role.id))) return;
  if (guildId === currentGuildId && can(Permissions.ADMINISTRATOR, guild)) return;
  return guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED") ? "locked" : "offer";
}

export function RoleEmojiUpsell({ guildId, onClose, onLeave }: { guildId: string; onClose(): void; onLeave(): void }) {
  const guild = getGuild(guildId);
  const light = useUserSetting(getTheme) === "light";
  const owned = getMember(guildId, getCurrentUserId())?.roles;
  const member = !!guild?.roles.some((role) => isSubscription(role) && owned?.includes(role.id));
  return <div className="roleEmojiUpsell" role="dialog" aria-label={t("cBjkcx")}>
    <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={onClose} />
    <img src={assetURL(light ? "b2f5d4d002a97f3a.svg" : "e41556aef6bdd4a2.svg")} alt="" />
    <Heading variant="heading-lg/semibold">{t("cBjkcx")}</Heading>
    <Text variant="body-md/normal">{member ? t("GoLM9z") : t("h0u/Hi", { serverName: guild?.name })}</Text>
    <Button autoFocus onClick={() => { onLeave(); navigate(channelPath(guildId, "role-subscriptions")); }}>{t(member ? "PjZ7Db" : "p8FG1D")}</Button>
  </div>;
}
