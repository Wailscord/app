import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Avatar, Button, DiscoveryCoachmark } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { CurrentUser } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { savePrimaryGuild } from "@/stores/actions/account";
import { profileVisibility } from "@/stores/actions/activityPrivacy";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { readJSON, writeJSON } from "@/stores/core";
import {
  DiscoveryContent, GUILD_TAG_AVAILABLE, GUILD_TAG_UPDATED, dismissDiscoveryContent, dismissDiscoveryObject, dismissRecurring,
  isDiscoveryObjectDismissed, useDiscoveryContent, useDiscoveryContentDismissed, useDismissedWithin,
} from "@/stores/discovery";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { activePrimaryGuild, serverTagOption, type TagOption } from "@/stores/primaryGuild";
import { useSelectedGuildId } from "@/stores/selected";
import { useUserSetting } from "@/stores/userSettings";
import { assetURL, userAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { openBadgeDirectory } from "@/views/profile/badges/AccountBadges";
import { useSquadTip } from "@/views/nitroSubscription/squadTip";
import { badgeId, badgeTier, fetchBadges, type DirectoryBadge } from "@/views/profile/badges/directory";
import { useQuestBarEmpty } from "@/views/quests/QuestBar";
import { openSettings } from "@/views/settings/store";
import { showStatusError } from "./AccountStatus";
import { TagLabel } from "./ServerTag";

const content = "https://cdn.discordapp.com/assets/content/";
const nameStyles = `${content}c0da8c4f64ef225b01b94a5c05d7fece18b9f36338c1f214ffb7b26299058973.webm`;
const privacyArt = `${content}6127c744cb2822ba2b138271130d9493e2579c126af2ee58921b6f988c6a46d6.svg`;
const seenTags = "wailscord-guild-tags-seen";
const DAY = 86_400_000;

interface TipProps { target: RefObject<HTMLElement | null> }
interface AccountTip { title: string; body: string; graphic?: ReactNode; label: "4P5I8V" | "pHo9tZ" | "eOoTMX"; act(): void }

function OneTimeTip({ target, id, tip, ...look }: TipProps & {
  id: typeof DiscoveryContent[keyof typeof DiscoveryContent]; tip: AccountTip; align?: "end"; graphicSize?: "lg"; gradient?: "purple" | "nitro-pink";
}) {
  const shown = useDiscoveryContent(id);
  const close = () => { void dismissDiscoveryContent(id).catch(showStatusError); };
  return <DiscoveryCoachmark {...look} shown={shown} target={target} position="top" title={tip.title} body={tip.body} graphic={tip.graphic}
    onClose={close} actions={<Button onClick={() => { close(); tip.act(); }}>{t(tip.label)}</Button>} />;
}

function NameStylesTip({ target, user }: TipProps & { user: CurrentUser }) {
  const reduced = useReducedMotion();
  return <OneTimeTip target={target} id={DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_COACHMARK} graphicSize="lg" gradient="nitro-pink" tip={{
    title: t("cYwrp8"), body: t(user.premium_type === 2 ? "TyUdka" : "dluV0R"), label: "4P5I8V", act: () => openSettings("profiles"),
    graphic: <video src={proxied(nameStyles)} autoPlay={!reduced} loop muted playsInline />,
  }} />;
}

const newBadges: number[] = [18, badgeId.streaming, badgeId.gameTime, badgeId.gameVariety];

function BadgesTip({ target }: TipProps) {
  const id = DiscoveryContent.BADGE_DIRECTORY_NUX_POPOVER;
  const dismissed = useDiscoveryContentDismissed(id);
  const [badges, setBadges] = useState<DirectoryBadge[]>();
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const connection = useLurkingStore((state) => state.connected ? state.generation : null);
  useEffect(() => {
    if (dismissed || connection == null) return;
    fetchBadges(privatePanelSession(() => mounted.current)).then(setBadges, () => undefined);
  }, [dismissed, connection]);
  if (dismissed || !badges) return null;
  const owned = badges.filter((badge) => badge.owned && newBadges.includes(badge.badge_id));
  const art = owned.flatMap((badge) => badgeTier(badge, badge.current_tier)?.simple_icon_url ?? []).slice(0, 3);
  return <OneTimeTip target={target} id={id} graphicSize="lg" tip={{
    title: t(owned.length ? "uwDBSq" : "5GD53o"), body: owned.length ? t("Mk5nzZ", { count: owned.length }) : t("2Rb7tE"), label: "pHo9tZ", act: () => openBadgeDirectory(),
    graphic: art.length ? <div className="acct_newBadges">{art.map((url) => <img key={url} src={proxied(url)} alt="" />)}</div> : undefined,
  }} />;
}

export function PrivateProfileTip({ target, user }: TipProps & { user: CurrentUser }) {
  const visibility = useUserSetting(profileVisibility);
  const limited = user.nsfw_allowed === false && visibility !== "PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS";
  const body = limited ? visibility === "PROFILE_VISIBILITY_FRIENDS_ONLY" ? "/hogEy" : "6hEfm1" : "bnNxW1";
  return <OneTimeTip target={target} id={DiscoveryContent.PRIVATE_PROFILE_COACHMARK} align="end" gradient="purple" tip={{
    title: t("Ve4nS1"), body: t(body), label: "eOoTMX", act: () => openSettings("profile-privacy"), graphic: <img src={proxied(privacyArt)} alt="" />,
  }} />;
}

const squadArt = "b7505f904287fcef.svg";
export function SquadTip({ target }: TipProps) {
  const shown = useSquadTip((state) => state.shown);
  const close = () => useSquadTip.setState({ shown: false }), values = { premiumGroupProductName: t("aFBQ3d") };
  return <DiscoveryCoachmark shown={shown} target={target} position="top" title={t("bx8sR9", values)} body={t("Pw4OFZ", values)}
    graphic={<img src={assetURL(squadArt)} alt="" />} onClose={close}
    actions={<Button onClick={() => { close(); openSettings("subscriptions"); }}>{t("DD26QR")}</Button>} />;
}

function TagTip({ target, user, tag, updated, onClose }: TipProps & { user: CurrentUser; tag: TagOption; updated: boolean; onClose(): Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const close = () => { void onClose().catch(showStatusError); };
  async function adopt() {
    setBusy(true);
    try {
      await savePrimaryGuild(user.id, tag.id);
      close();
    } catch { showToast(t("4sILBU"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <DiscoveryCoachmark shown target={target} position="top" title={t(updated ? "m/Tc3n" : "VFqnyU", { guildName: tag.name })} body={t("DrAXIr")}
    graphic={<div className="acct_tagTip">
      <Avatar size={32} src={userAvatarURL(user, false, 64)} aria-hidden /><strong>{displayName(user)}</strong><TagLabel tag={tag} size={16} />
    </div>} onClose={close} actions={<>
      <Button variant="secondary" onClick={() => { close(); openSettings("profiles"); }}>{t("s5vZlQ")}</Button>
      <Button submitting={busy} onClick={() => void adopt()}>{t("jwEaiX")}</Button>
    </>} />;
}

function useTagTip(user: CurrentUser) {
  const selected = useGuild(useSelectedGuildId());
  const wearing = useGuild(user.primary_guild?.identity_guild_id);
  const offered = serverTagOption(selected, user.id), worn = serverTagOption(wearing, user.id);
  const recent = useDismissedWithin(GUILD_TAG_UPDATED, DAY);
  const active = activePrimaryGuild(user);
  const seen = readJSON<Record<string, string>>(seenTags, {});
  if (offered && !(active?.identity_guild_id === offered.id && active.tag === offered.tag) && !isDiscoveryObjectDismissed(GUILD_TAG_AVAILABLE, offered.id)) {
    return { tag: offered, updated: false, dismiss: () => dismissDiscoveryObject(GUILD_TAG_AVAILABLE, offered.id) };
  }
  if (!worn || user.primary_guild?.tag !== null || seen[worn.id] === worn.tag || recent) return;
  return { tag: worn, updated: true, dismiss: () => {
    writeJSON(seenTags, { ...seen, [worn.id]: worn.tag });
    return dismissRecurring(GUILD_TAG_UPDATED);
  } };
}

export function AccountCoachmarks({ target, user, children }: TipProps & { user: CurrentUser; children: ReactNode }) {
  const quiet = useQuestBarEmpty();
  const tag = useTagTip(user);
  if (!quiet) return null;
  if (tag) return <TagTip key={tag.tag.id} target={target} user={user} tag={tag.tag} updated={tag.updated} onClose={tag.dismiss} />;
  return <>{children}<NameStylesTip target={target} user={user} /><BadgesTip target={target} /></>;
}
