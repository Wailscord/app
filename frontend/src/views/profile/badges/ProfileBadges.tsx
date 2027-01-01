import { useEffect, useMemo, useRef, type MouseEvent, type ReactElement } from "react";
import { AnchoredLayer, Text, Tooltip, cx, useClickOutside, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { useHook } from "@/extensions/hooks";
import { Slot } from "@/extensions/Slot";
import { useContributions } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { PencilIcon, PlusSmallIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { ProfileBadge, ProfileData } from "../useProfileData";
import { openBadgeDirectory } from "./AccountBadges";
import { BadgeTips } from "./BadgeTips";
import { loadUserBadges, profileBadgeId, useUserBadges } from "./catalog";
import { badgeArt, badgeId, badgeTier, obtainedAt, type DirectoryBadge } from "./directory";
import { CustomizeBadges } from "./CustomizeBadges";
import { draftBadges, useBadgeCustomizer, type BadgeDraft } from "./useBadgeDraft";
import "./badges.css";

const SHOWN = 6;
const iconURL = (badge: ProfileBadge) => proxied(`https://cdn.discordapp.com/badge-icons/${badge.icon}.png`);

function cardText(badge: DirectoryBadge | undefined, fallback: string) {
  if (!badge) return { title: fallback };
  const tier = badgeTier(badge, badge.current_tier), nitro = badge.badge_id === badgeId.nitro;
  const name = nitro ? t("Ipxkog") : badge.name, tierName = tier?.name ?? (nitro ? tier?.key : undefined);
  const thrown = badge.badge_id === badgeId.void ? badge.stats?.find(({ unit }) => unit === "burnt_orbs")?.value : undefined;
  const obtained = obtainedAt(badge);
  const body = badge.info_label || (obtained ? t("0aEh2a", { date: new Date(obtained) }) : undefined);
  if (nitro) return { title: tierName == null ? name : `${name} ${tierName}`, body };
  if (thrown != null) return { eyebrow: name, title: t("SXPtrb", { count: thrown }), body: t("ZzNZM2", { count: thrown }) };
  return tierName == null ? { title: name, body } : { eyebrow: name, title: String(tierName), body };
}

function Card({ badge, detail, legacyName }: { badge: ProfileBadge; detail?: DirectoryBadge; legacyName?: string }) {
  const reduced = useReducedMotion();
  const hidden = useStreamerMode(hidePersonalInformation);
  const tier = detail && badgeTier(detail, detail.current_tier);
  const art = detail && badgeArt(...reduced ? [] : [tier?.complex_icon_animated_url, detail.complex_icon_animated_url],
    tier?.complex_icon_static_url, detail.complex_icon_static_url, tier?.simple_icon_url, detail.simple_icon_url);
  const text: { eyebrow?: string; title: string; body?: string } = badge.id === "legacy_username"
    ? { title: detail?.name ?? badge.description, body: hidden ? t("Br1ls3") : legacyName } : cardText(detail, badge.description);
  return <div className="abd-card-tip">
    <img src={art ? proxied(art) : iconURL(badge)} alt="" />
    {text.eyebrow && <Text variant="body-sm/medium" color="text-subtle">{text.eyebrow}</Text>}
    <Text variant="display-sm" color="text-strong" className="abd-tip-title">{text.title}</Text>
    {text.body && <Text variant="body-sm/medium" color="text-subtle">{text.body}</Text>}
  </div>;
}

function BadgeTip({ children, ...card }: Parameters<typeof Card>[0] & { children: ReactElement }) {
  return <Tooltip labelChild={false} delay={300} text={<Card {...card} />}>{children}</Tooltip>;
}

function localized(badge: ProfileBadge, profile: ProfileData["profile"]): ProfileBadge {
  const premium = profile?.premium_since, boosting = profile?.premium_guild_since;
  if (premium && (badge.id === "premium" || badge.id.startsWith("premium_tenure_"))) {
    return { ...badge, description: t(badge.id === "premium" ? "8zbGNR" : "Hu4jfi", { date: new Date(premium) }) };
  }
  if (typeof boosting === "string" && badge.id.startsWith("guild_booster_lvl")) return { ...badge, description: t("IWkAq7", { date: new Date(boosting) }) };
  return badge;
}

interface ListProps { badges: ProfileBadge[]; data: ProfileData; catalog?: DirectoryBadge[]; children(badge: ProfileBadge, image: ReactElement, number?: number): ReactElement }

function BadgeIcons({ badges, data: { profile }, catalog, children }: ListProps) {
  const legacyName = typeof profile?.legacy_username === "string" ? profile.legacy_username : undefined;
  return badges.map((entry) => {
    const badge = localized(entry, profile), number = profileBadgeId(badge.id);
    const image = <img className="up-badge" src={badge.src ?? iconURL(badge)} alt="" draggable={false} />;
    return <BadgeTip key={badge.id} badge={badge} detail={catalog?.find((row) => row.badge_id === number)} legacyName={legacyName}>{children(badge, image, number)}</BadgeTip>;
  });
}

export function CustomBadges({ data, draft }: { data: ProfileData; draft: BadgeDraft }) {
  const list = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [list, layer], []);
  const id = data.user?.id;
  const hooked = useHook("profile.badges", data.badges, { userId: id ?? "" });
  const open = useBadgeCustomizer((s) => s.open);
  const unread = useExperimentBucket("2026-10-badges-unread-state") === 1 && draft.owned.some((badge) => badge.has_updates === true);
  const show = (next: boolean) => {
    useBadgeCustomizer.setState({ open: next });
    if (!next) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  useEscapeLayer(() => show(false), open);
  useClickOutside(refs, () => show(false), open, ".menuLayer");
  const badges = draft.loaded ? draftBadges(hooked, draft.owned, draft.layout) : hooked;
  const rest = Math.max(0, badges.length - SHOWN), fresh = unread ? `, ${t("y2b7CA")}` : "";
  const trigger = { ref: button, type: "button" as const, "aria-haspopup": "dialog" as const, "aria-expanded": open, onClick: (event: MouseEvent) => { event.stopPropagation(); show(!open); } };
  return <>
    <div ref={list} className={cx("up-badgeList is-customizable", badges.length > 0 && !rest && "has-edit", unread && "has-unread")} role={badges.length ? "group" : undefined}
      aria-label={badges.length ? `${t("VWV0y5")}${fresh}` : undefined} onClick={badges.length ? () => show(!open) : undefined}>
      {badges.length > 0 && <BadgeTips target={list} />}
      {unread && <span className="up-badgeUnread" aria-hidden />}
      {!badges.length && <button {...trigger} className="up-badgeAdd wc-focus-ring" aria-label={unread ? `${t("l6w3Vj")}${fresh}` : undefined}>
        <PlusSmallIcon size="xs" color="currentColor" /><Text tag="span" variant="body-sm/normal">{t("l6w3Vj")}</Text></button>}
      <BadgeIcons badges={badges.slice(0, SHOWN)} data={data} catalog={draft.owned}>{(badge, image) => <span className="up-badgeLink" role="img" aria-label={badge.description}>{image}</span>}</BadgeIcons>
      {rest > 0 && <Text tag="span" variant="body-sm/normal" className="up-badgeMore" aria-label={t("eIHfGZ", { overflow_count: rest })}>{tx("n7CiSK", { count: rest })}</Text>}
      {badges.length > 0 && <Tooltip text={t("PXIyjF")} labelChild={false}><button {...trigger} className="up-badgeEdit wc-focus-ring" aria-label={t("PXIyjF")}><PencilIcon size="xs" color="currentColor" /></button></Tooltip>}
    </div>
    {data.user && <Slot name="user.badges" props={{ user: data.user, guildId: data.guildId ?? undefined }} />}
    {open && <AnchoredLayer layerRef={layer} target={list} position="bottom" align="start" spacing={4}>{() => <CustomizeBadges draft={draft} close={() => show(false)} />}</AnchoredLayer>}
  </>;
}

export function ProfileBadges({ data, onBadges }: { data: ProfileData; onBadges?: () => void }) {
  const { user, isSelf } = data, id = user?.id, bot = user?.bot === true;
  const badges = useHook("profile.badges", data.badges, { userId: id ?? "" });
  const catalog = useUserBadges(id), shown = badges.length > 0;
  useEffect(() => { if (id && shown) void loadUserBadges(id); }, [id, shown]);
  const decorated = useContributions((s) => s.slots.some(({ slot }) => slot === "user.badges"));
  if (!user || !shown && !decorated) return null;
  const open = (selected?: number) => onBadges ? onBadges() : openBadgeDirectory(selected, isSelf ? undefined : { id: user.id, name: user.global_name ?? user.username });
  const rest = bot ? 0 : Math.max(0, badges.length - SHOWN);
  return <div className={cx("up-badgeList", bot && "is-plain")} role="group" aria-label={t("VWV0y5")}>
    <BadgeIcons badges={rest ? badges.slice(0, SHOWN) : badges} data={data} catalog={catalog?.badges}>{(badge, image, number) => bot ?
      <a className="up-badgeLink" aria-label={badge.description} {...contentLink(badge.link)}>{image}</a> :
      <button type="button" className="up-badgeLink wc-focus-ring" aria-label={onBadges ? `${badge.description}, ${t("fN2how")}` : badge.description} aria-haspopup="dialog" onClick={() => open(number)}>{image}</button>}</BadgeIcons>
    {rest > 0 && <button type="button" className="up-badgeMore wc-focus-ring" aria-label={t("eIHfGZ", { overflow_count: rest })} aria-haspopup="dialog" onClick={() => open()}>
      <Text tag="span" variant="body-sm/normal" aria-hidden>{tx("n7CiSK", { count: rest })}</Text></button>}
    <Slot name="user.badges" props={{ user, guildId: data.guildId ?? data.member?.guild_id ?? undefined }} />
  </div>;
}
