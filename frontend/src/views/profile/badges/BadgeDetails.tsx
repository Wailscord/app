import { useState } from "react";
import { Button, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { ExperimentalEpicIcon, ExperimentalMythicIcon, ExperimentalRareIcon, LockIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useDataConsents } from "@/stores/actions/consent";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { openSettings } from "@/views/settings/store";
import { badgeArt, badgeId, badgeTier, obtainedAt, progressMeter, type BadgeMeter, type DirectoryBadge } from "./directory";

interface DetailProps {
  badge: DirectoryBadge;
  panelId: string;
  session: PrivatePanelSession;
  unread: boolean;
  close(): void;
  onGift(): void;
  owner?: { name: string; mine?: DirectoryBadge; viewMine(): void };
  retry?: () => void;
}

function Rarity({ value }: { value?: number | null }) {
  const tag = value === 2 ? ["rare", ExperimentalRareIcon, t("sTx/5z")] as const
    : value === 3 ? ["epic", ExperimentalEpicIcon, t("RD8RiN")] as const
    : value === 5 ? ["mythic", ExperimentalMythicIcon, t("vqc1ol")] as const : null;
  if (!tag) return null;
  const [name, Icon, text] = tag;
  return <span className={`abd-rarity abd-${name}`}><Icon size="xxs" color="currentColor" aria-hidden />{text}</span>;
}

function status(badge: DirectoryBadge, legacy: boolean, unknownDate: string) {
  if (!badge.owned) return t("uHtDcT");
  if (badge.badge_id === badgeId.april) return t("5LcHT0");
  const obtained = obtainedAt(badge);
  if (obtained && badge.badge_id !== badgeId.staff) {
    return t("XmaiRQ", { date: new Date(obtained) });
  }
  return legacy ? unknownDate : t("sTFApF");
}

function Progress({ meter }: { meter: BadgeMeter }) {
  const currentArt = badgeArt(meter.current?.simple_icon_url, meter.current?.complex_icon_static_url);
  const nextArt = badgeArt(meter.next.simple_icon_url, meter.next.complex_icon_static_url);
  return <div className="abd-progress">
    <Text variant="body-sm/medium">{t("2m/g2c")}</Text>
    <div className="abd-level">
      {currentArt && <img alt="" src={proxied(currentArt)} draggable={false} />}
      <div>
        {meter.helper && <Text variant="body-sm/medium">{meter.helper}</Text>}
        {(meter.indeterminate || meter.percent != null) && <div role="progressbar" aria-label={meter.helper || t("Uwhb1l")}
          className="abd-meter" aria-valuenow={meter.percent}>
          <div style={{ width: meter.indeterminate ? undefined : `${meter.percent}%` }} />
        </div>}
      </div>
      {nextArt && <img alt="" src={proxied(nextArt)} draggable={false} />}
    </div>
  </div>;
}

function actionFor(badge: DirectoryBadge, upgrade: boolean, onGift: () => void) {
  switch (badge.badge_id) {
    case badgeId.staff: return { label: t("q7A8hP"), run: () => openContentLink("https://discord.com/careers") };
    case badgeId.nitro: return { label: upgrade ? t("uKFeS1") : badge.owned ? t("xGjjkd") : t("BTxm69"), run: () => navigate("/store") };
    case badgeId.booster: return { label: badge.owned ? t("VMvz3m") : t("xFVZeU"), run: () => openSettings("server-boost") };
    case badgeId.quests: return { label: t("swICIT"), run: () => navigate("/quest-home") };
    case badgeId.orbs: return { label: t("fG3RIg"), run: () => navigate("/shop?tab=orbs") };
    case badgeId.gifting: return { label: t("nUA/JW"), run: onGift };
  }
}

export function BadgeDetails({ badge, session, panelId, close, unread, retry, onGift, owner }: DetailProps) {
  const reduced = useReducedMotion();
  const premium = useCurrentUser()?.premium_type;
  const personalized = useDataConsents((state) => state.values?.personalization === true);
  const voidEnabled = useExperimentBucket("2026-10-orb-void") === 1;
  const blocked = useExperimentBucket("2026-03-block-purchases") === 1;
  const id = badge.badge_id;
  const nitro = id === badgeId.nitro;
  const upgrade = nitro && (premium === 1 || premium === 3);
  const tiers = badge.tiers;
  const tier = badgeTier(badge, badge.owned ? badge.current_tier : badge.next_tier) ?? tiers?.[0];
  const animated = reduced ? undefined : badgeArt(tier?.complex_icon_animated_url, badge.complex_icon_animated_url);
  const graphic = animated ?? badgeArt(tier?.complex_icon_static_url, badge.complex_icon_static_url, tier?.simple_icon_url, badge.simple_icon_url);
  const tierName = tier?.name ?? (nitro ? tier?.key : undefined);
  const name = nitro ? `${t("Ipxkog")}${tierName != null ? ` ${tierName}` : ""}` : badge.owned && tierName != null ? tierName : badge.name;
  const legacy = id <= badgeId.orbs && !badge.is_earnable;
  const [unknownDate] = useState(() => [t("6zFA/T"), t("wzZHKl"), t("+ED/nf")][Math.floor(Math.random() * 3)]);
  const [unlock] = useState(() => unread && !reduced ? (badgeTier(badge, badge.previous_acked_tier) ? t("K3TdAp") : t("4oIsxf")) : undefined);
  const viewer = owner ? owner.mine : badge;
  const meter = owner ? undefined : progressMeter(badge, personalized);
  const gone = owner && !viewer?.owned && !badge.is_earnable && id !== badgeId.staff && id !== badgeId.void;
  const hasTiers = tiers != null && tiers.length > 0;
  const description = id === badgeId.void && !voidEnabled ? undefined : upgrade ? t("qkwSSp")
    : viewer?.owned && viewer.tiers?.length && viewer.next_tier == null ? t("jY5xAL") : viewer?.description ?? badge.description;
  const action = id === badgeId.gifting && blocked ? undefined : actionFor(viewer ?? { ...badge, owned: false }, upgrade, onGift);
  function leave(run: () => void) {
    try { session.assertCurrent(); } catch { close(); return; }
    if (run !== onGift) close();
    run();
  }
  return <div role="tabpanel" id={panelId} aria-labelledby={`${panelId}-${id}`} tabIndex={0} className="abd-detail scroller-base scroller-thin">
    <div className="abd-detail-header">{retry && <><Text role="alert" variant="body-xs/medium">{t("iufib1")}</Text>
      <Button size="tiny" variant="secondary" onClick={retry}>{t("7NqTJn")}</Button></>}</div>
    {graphic && <img className={`abd-art${animated && nitro ? " abd-art-nitro" : ""}`} alt="" src={proxied(graphic)} draggable={false} />}
    <div className="abd-identity">
      {unlock && <Text variant="heading-lg/semibold" role="status" className="abd-unlock">{unlock}</Text>}
      {!nitro && badge.owned && tierName != null && <Text variant="body-sm/medium" color="text-subtle">{badge.name}</Text>}
      <Text tag="h2" variant={nitro ? "nitro-sm" : "display-sm"} color="text-strong">{name}</Text>
      <Text variant="body-xs/medium" color="text-subtle" className="abd-meta">
        {badge.info_label && <span>{badge.info_label}</span>}
        <span>{status(badge, legacy, unknownDate)}</span>
        {badge.owned && <Rarity value={tier?.rarity ?? badge.rarity} />}
      </Text>
    </div>
    {meter === "consent" && <Text className="abd-notice" variant="body-sm/medium">{tx("Zh44ni", {
      $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => leave(() => openSettings("data-privacy"))}>{label}</button>,
    })}</Text>}
    {(hasTiers || description || meter && meter !== "consent") && <div className="abd-card">
      {meter && meter !== "consent" && <Progress meter={meter} />}
      {description && <div className={`abd-description${hasTiers ? "" : " abd-stacked"}`}>
        <div>
          {legacy && <Text variant="body-xs/medium" color="text-subtle">{t("/Gmn3f")}</Text>}
          <Text variant="body-sm/medium">{description}</Text>
        </div>
        {action && <Button size="small" variant={viewer?.owned && !upgrade ? "secondary" : "brand"} onClick={() => leave(action.run)}>{action.label}</Button>}
      </div>}
      {hasTiers && owner && <Text variant="body-sm/medium" className="abd-progress-owner">{t("KyTwIh", { username: owner.name })}</Text>}
      {hasTiers && <div role="list" aria-label={badge.name} className="abd-timeline">
        {tiers.map((level) => {
          const src = badgeArt(level.simple_icon_url, level.complex_icon_static_url);
          const milestone = !level.owned && upgrade ? t("VPu695") : level.milestone_text;
          return <div role="listitem" key={level.key} className={badge.owned && !level.owned ? "abd-locked" : undefined}>
            {src && <img alt="" src={proxied(src)} draggable={false} />}
            {level.name && <Text variant="body-xs/semibold" color={level.owned ? "text-default" : "text-muted"}>{level.name}</Text>}
            {milestone && <Text variant="body-xs/normal" color={level.owned ? "text-subtle" : "text-muted"}>
              {!level.owned && <LockIcon size="xxs" aria-hidden />}{milestone}
            </Text>}
            <span className="abd-sr">{level.owned ? t("sTFApF") : t("uHtDcT")}</span>
          </div>;
        })}
      </div>}
    </div>}
    {gone && <Text className="abd-notice" variant="body-sm/medium">{tx("vFekBs", {
      $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={owner.viewMine}>{label}</button>,
    })}</Text>}
  </div>;
}
