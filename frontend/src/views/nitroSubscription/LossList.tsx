import { useMemo, type CSSProperties, type ReactNode } from "react";
import { Anchor, Avatar, Text, TextButton, cx } from "@/components/common";
import { BoostGemIcon, NitroWheelIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { useGuilds } from "@/stores/guild";
import { useCurrentUser } from "@/stores/user";
import { assetURL, emojiURL, userAvatarURL } from "@/utils/cdn";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { customEmojiById, frequentlyUsed } from "@/views/expression";
import { emojiFrecency } from "@/views/expression/emojiData";
import { BoostGuildIcon } from "@/views/guildSpace/boosts/ServerPicker";
import { useBoostSlots } from "@/views/guildSpace/boosts/slots";
import { openTenureBadges } from "@/views/profile/badges/TenureBadges";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { useProfileData, type ProfileData } from "@/views/profile/useProfileData";
import { useQuestTheme } from "@/views/quests/QuestParts";
import { openSettings } from "@/views/settings/store";
import type { NitroTier } from "./model";
import { tenureBadges, tenureProgress } from "./tenure";
import "./nitroSubscription.css";

type LossRow = "badge" | "profile" | "emoji" | "boosts" | "screen" | "uploads";
const rows: Readonly<Record<NitroTier, { cancel: readonly LossRow[]; downgrade: readonly LossRow[] }>> = {
  basic: { cancel: ["emoji", "uploads"], downgrade: ["emoji", "uploads"] },
  classic: { cancel: ["profile", "emoji", "screen", "uploads", "boosts"], downgrade: ["profile", "screen", "boosts"] },
  nitro: { cancel: ["badge", "profile", "emoji", "boosts", "screen", "uploads"], downgrade: ["profile", "boosts", "screen"] },
};
const art = {
  dark: { boosts: "f30ca678d7e3549e.svg", emoji: "27244382f9e8cc5f.svg", uploads: "b8183e94e7ff0020.svg", screen: "893dc4a04464a54a.svg" },
  light: { boosts: "b5a84c68f2051c39.svg", emoji: "d403174a2d73fc48.svg", uploads: "351b85bf9e59346f.svg", screen: "893dc4a04464a54a.svg" },
};
const nitroDetails = "115000435108", streamQuality = "360040816151#h_01F02D2RBXRNRC20WS3ZHMMC";
const plain = { $b: (children: ReactNode) => children };
const metals: Readonly<Record<number, string>> = { 1: "bronze", 3: "silver", 6: "gold", 12: "platinum", 24: "diamond", 36: "emerald", 60: "ruby", 72: "opal" };

function Row({ text, values, article, onLearnMore, children }: {
  text: MessageKey; values?: Record<string, unknown>; article?: string; onLearnMore?(): void; children: ReactNode;
}) {
  return <li>
    <div className="nitroLossText"><Text variant="body-md/normal">{tx(text, { ...plain, ...values })}</Text>
      {article ? <Text variant="body-md/medium"><Anchor href={`https://support.discord.com/hc/articles/${article}`}>{t("hvVgAZ")}</Anchor></Text> :
        <TextButton onClick={onLearnMore}>{t("hvVgAZ")}</TextButton>}</div>
    <div className="nitroLossVisual">{children}</div>
  </li>;
}

function BadgeRow({ profile, onClose }: { profile: ProfileData; onClose(): void }) {
  const since = profile.profile?.premium_since;
  if (!since) return null;
  const { earned, days, daysToNext } = tenureProgress(since);
  const shown = earned ?? tenureBadges[0], streak = Math.max(days, 1), years = streak >= 365, metal = metals[shown.months];
  const gradient = { "--badge-start": `var(--expressive-gradient-tenure-badge-${metal}-start)`, "--badge-end": `var(--expressive-gradient-tenure-badge-${metal}-end)` } as CSSProperties;
  return <Row text={!earned ? "pwkxYF" : years ? "/ojPfi" : "IItWYo"} values={{ time: !earned ? daysToNext ?? 1 : years ? Math.floor(streak / 365) : streak }}
    onLearnMore={() => { onClose(); openTenureBadges(); }}>
    <div className="nitroLossBadge" style={gradient}><img src={assetURL(shown.asset)} alt={t(shown.name)} /></div></Row>;
}

function ProfileRow({ tier, profile, onClose }: { tier: NitroTier; profile: ProfileData; onClose(): void }) {
  const { user, name, banner, accent, theme } = profile;
  if (!user) return null;
  const avatar = <Avatar src={userAvatarURL(user, false, 56)} size={56} aria-label={user.username} />;
  const label = <div className="nitroLossName"><Text variant="body-md/semibold" color="interactive-text-active" lineClamp={1}>{name}</Text>
    <NitroWheelIcon size="md" color="var(--interactive-text-active)" /></div>;
  return <Row text={tier === "classic" ? "xCaYwE" : "gpqr+n"} onLearnMore={() => { onClose(); openUserProfileModal(user.id); }}>
    {tier === "classic" ? <div className="nitroLossClassic">{avatar}{label}</div> :
      <div className={cx("nitroLossProfile", theme.className)} style={theme.style}>
        <div className="nitroLossBanner" style={banner ? { backgroundImage: `url("${banner}")` } : { backgroundColor: accent }} />{avatar}{label}</div>}
  </Row>;
}

function EmojiRow({ tier, fallback }: { tier: NitroTier; fallback: string }) {
  const still = useReducedMotion();
  const emojis = useMemo(() => frequentlyUsed(emojiFrecency(), customEmojiById()).filter((emoji) => emoji.type === "custom").slice(0, 3), []);
  return <Row text={tier === "classic" ? "couiKJ" : "0hUHi6"} article={nitroDetails}>
    {emojis.length ? <div className="nitroLossEmoji">{emojis.map((emoji) => <img key={emoji.id} alt="" src={emojiURL(emoji.id, !still && emoji.animated, 58)} />)}</div> :
      <img alt="" src={fallback} />}
  </Row>;
}

function BoostRow({ tier, fallback, onClose }: { tier: NitroTier; fallback: string; onClose(): void }) {
  const { slots } = useBoostSlots(), guilds = useGuilds();
  const counts = new Map<string, number>();
  for (const { premium_guild_subscription: applied } of slots) if (applied) counts.set(applied.guild_id, (counts.get(applied.guild_id) ?? 0) + 1);
  const [id, boostCount] = [...counts].filter(([id]) => guilds.some((guild) => guild.id === id)).sort((a, b) => b[1] - a[1])[0] ?? [];
  const guild = guilds.find((row) => row.id === id);
  return <Row text={tier === "classic" ? "K4Hv69" : "wRxEDW"} onLearnMore={() => { onClose(); openSettings("server-boost"); }}>
    {guild ? <div className="nitroLossBoost"><BoostGuildIcon guild={guild} size={40} /><Text variant="body-md/normal" color="text-strong" lineClamp={1}>{guild.name}</Text>
      <span><BoostGemIcon size="custom" width={16} height={16} color="var(--guild-boosting-pink)" /><Text variant="body-xs/normal" color="text-strong" lineClamp={1}>{tx("Ou/g/P", { boostCount })}</Text></span></div> :
      <img alt="" src={fallback} />}
  </Row>;
}

export function LossList({ tier, downgrade = false, onClose }: { tier: NitroTier; downgrade?: boolean; onClose(): void }) {
  const profile = useProfileData(useCurrentUser()?.id ?? "", null);
  const images = art[useQuestTheme()];
  const src = (name: keyof typeof images) => assetURL(images[name]);
  return <ul className="nitroLossList">{rows[tier][downgrade ? "downgrade" : "cancel"].map((row) => {
    switch (row) {
      case "badge": return <BadgeRow key={row} profile={profile} onClose={onClose} />;
      case "profile": return <ProfileRow key={row} tier={tier} profile={profile} onClose={onClose} />;
      case "emoji": return <EmojiRow key={row} tier={tier} fallback={src("emoji")} />;
      case "boosts": return <BoostRow key={row} tier={tier} fallback={src("boosts")} onClose={onClose} />;
      case "screen": return <Row key={row} text="wK04T1" article={streamQuality}><img alt="" src={src("screen")} /></Row>;
      case "uploads": return <Row key={row} text={tier === "nitro" ? "GsOFRJ" : "wFWO6D"} article={nitroDetails}><img alt="" src={src("uploads")} /></Row>;
    }
  })}</ul>;
}
