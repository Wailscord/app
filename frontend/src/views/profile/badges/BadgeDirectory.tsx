import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useUser } from "@/stores/user";
import { userAvatarURL } from "@/utils";
import { ChooseGift } from "@/views/settings/GiftInventory";
import { acknowledgeBadge, badgeArt, badgeId, badgeTier, fetchBadges, type BadgeLayout, type BadgeOwner, type DirectoryBadge } from "./directory";
import { BadgeDetails } from "./BadgeDetails";
import { loadUserBadges, useUserBadges } from "./catalog";
import { CustomizeBadges } from "./CustomizeBadges";

interface DirectoryProps {
  session: PrivatePanelSession;
  initial?: DirectoryBadge[];
  selected?: number;
  target?: BadgeOwner;
  close(): void;
  revoke(): void;
}

function BadgeTabs({ badges, selected, title, label = title ?? t("UqnlQF"), unread, onSelect, panelId }: {
  label?: string;
  badges: DirectoryBadge[]; selected?: DirectoryBadge; title?: string; unread: boolean;
  onSelect(badge: DirectoryBadge): void; panelId: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  if (!badges.length) return null;
  const entry = selected && badges.includes(selected) ? selected : badges[0];
  function navigate(event: KeyboardEvent, index: number) {
    const advance = document.dir === "rtl" ? -1 : 1;
    switch (event.key) {
      case "Home": index = 0; break;
      case "End": index = badges.length - 1; break;
      case "ArrowLeft": index -= advance; break;
      case "ArrowRight": index += advance; break;
      default: return;
    }
    event.preventDefault();
    const tabs = group.current?.querySelectorAll<HTMLButtonElement>("[role=tab]");
    tabs?.[(index + badges.length) % badges.length]?.focus();
  }
  return <section className="abd-section">
    {title && <Heading variant="heading-xs/medium">{title}</Heading>}
    <div ref={group} role="tablist" aria-label={label} className="abd-grid">
      {badges.map((badge, index) => {
        const active = selected === badge;
        const tier = badgeTier(badge, badge.owned ? badge.current_tier : badge.next_tier);
        const tierName = tier?.name ?? (badge.badge_id === badgeId.nitro ? tier?.key : undefined);
        const name = tierName != null ? `${badge.name}, ${tierName}` : badge.name;
        const updated = unread && badge.has_updates === true;
        const icon = badgeArt(badge.simple_icon_url, tier?.simple_icon_url, badge.complex_icon_static_url);
        return <button key={badge.badge_id} id={`${panelId}-${badge.badge_id}`} className="abd-tile wc-focus-ring" type="button"
          role="tab" aria-selected={active} aria-controls={active ? panelId : undefined} tabIndex={entry === badge ? 0 : -1}
          aria-label={updated ? `${name}, ${t("y2b7CA")}` : name} title={name} onKeyDown={(event) => navigate(event, index)}
          onClick={(event) => { event.currentTarget.focus(); onSelect(badge); }}>
          {updated && !active && <span className="abd-dot" />}
          {icon && <img src={proxied(icon)} draggable={false} alt="" />}
        </button>;
      })}
    </div>
  </section>;
}

function OwnerDirectory({ session, target, selected: opened, close, revoke }: DirectoryProps & { target: BadgeOwner }) {
  const catalog = useUserBadges(target.id), mine = useUserBadges(session.account);
  const user = useUser(target.id);
  const [selection, select] = useState(opened);
  const [own, setOwn] = useState<{ badge?: number }>();
  const panelId = useId();
  useEffect(() => { void loadUserBadges(target.id); void loadUserBadges(session.account); }, [target.id, session.account]);
  if (own) return <OwnDirectory session={session} selected={own.badge} close={close} revoke={revoke} />;
  const owned = catalog?.badges.filter((badge) => badge.owned) ?? [];
  const selected = owned.find((badge) => badge.badge_id === selection) ?? owned[0];
  const letters = Array.from(target.name), username = letters.length > 19 ? `${letters.slice(0, 19).join("")}...` : target.name;
  return <Modal aria-label={t("PEjP4L")} className="abd-modal" size="dynamic" onClosing={revoke} onClose={close}>
    {!catalog || catalog.failed && !owned.length ? <CatalogState failed={!!catalog?.failed} retry={() => void loadUserBadges(target.id, true)} /> : <>
      <div className="abd-sidebar">
        <header><Heading variant="heading-lg/semibold" color="text-strong" className="abd-owner">{user && <Avatar size={24} src={userAvatarURL(user, false, 48)} aria-hidden />}{tx("EIcwoe", { username })}</Heading>
          <Text variant="body-sm/medium" color="text-subtle">{t("75s2Rq")}</Text></header>
        <div className="abd-list scroller-base scroller-thin"><BadgeTabs badges={owned} selected={selected} panelId={panelId} unread={false} label={t("BCjSZy", { username: target.name })} onSelect={(badge) => select(badge.badge_id)} /></div>
        <footer><Button variant="secondary" size="small" fullWidth onClick={() => setOwn({})}>{t("msyp90")}</Button></footer>
      </div>
      {selected && <BadgeDetails key={selected.badge_id} badge={selected} panelId={panelId} session={session} close={close} onGift={() => undefined} unread={false}
        owner={{ name: target.name, mine: mine?.badges.find((badge) => badge.badge_id === selected.badge_id), viewMine: () => setOwn({}) }} />}
    </>}
  </Modal>;
}

function CatalogState({ failed, retry }: { failed: boolean; retry(): void }) {
  return <div className="abd-state">{failed ? <>
    <Heading variant="heading-lg/semibold" role="alert">{t("iufib1")}</Heading>
    <Text variant="body-sm/medium" color="text-subtle">{t("eAn6z2")}</Text>
    <Button size="small" onClick={retry}>{t("7NqTJn")}</Button>
  </> : <Spinner aria-label={t("pfChQr")} />}</div>;
}

export default function BadgeDirectory({ target, ...props }: DirectoryProps) {
  return target && target.id !== props.session.account ? <OwnerDirectory {...props} target={target} /> : <OwnDirectory {...props} />;
}

function OwnDirectory({ session, initial, selected: opened, close, revoke }: DirectoryProps) {
  const [catalog, setCatalog] = useState(initial);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState(opened);
  const [customizing, setCustomizing] = useState(false);
  const [gifting, setGifting] = useState(false);
  const purchasesBlocked = useExperimentBucket("2026-03-block-purchases") === 1;
  const [draft, setDraft] = useState<BadgeLayout>();
  const pending = useRef(new Set<number>());
  const [acking, setAcking] = useState(false);
  const [ackFailure, setAckFailure] = useState<number>();
  const unread = useExperimentBucket("2026-10-badges-unread-state") === 1;
  const panelId = useId();
  useEffect(() => {
    if (catalog) return;
    let active = true;
    fetchBadges(session).then((badges) => { if (active) setCatalog(badges); }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [session, catalog, attempt]);

  const owned = catalog?.filter((badge) => badge.owned) ?? [];
  const earnable = catalog?.filter((badge) => !badge.owned && badge.is_earnable === true) ?? [];
  const selected = catalog?.find((badge) => badge.badge_id === selection && (badge.owned || badge.is_earnable)) ??
    (unread ? owned.find((badge) => badge.has_updates === true) : undefined) ?? owned[0] ?? earnable[0];

  async function select(badge: DirectoryBadge) {
    setCustomizing(false);
    const id = badge.badge_id;
    setSelection(id);
    if (!unread || badge.has_updates !== true || pending.current.has(id)) return;
    pending.current.add(id);
    setAcking(true);
    setAckFailure(undefined);
    try {
      const refreshed = await acknowledgeBadge(session, badge);
      session.assertCurrent();
      setCatalog((current) => current?.map((row) => row === badge ? refreshed : row));
    } catch {
      setAckFailure(id);
    } finally {
      pending.current.delete(id);
      if (!pending.current.size) setAcking(false);
    }
  }

  if (gifting && !purchasesBlocked) return <ChooseGift close={close} />;
  if (customizing) return <CustomizeBadges session={session} owned={owned} unread={unread} draft={draft} setDraft={setDraft}
    onSelect={select} close={close} onBack={() => setCustomizing(false)} onSaved={() => {
      setCustomizing(false);
      setDraft(undefined);
      setCatalog(undefined);
    }} />;

  return <Modal aria-label={t("PEjP4L")} className="abd-modal" size="dynamic" onClosing={revoke} onClose={close}>
    {!catalog ? <CatalogState failed={error} retry={() => { setError(false); setAttempt((n) => n + 1); }} /> : <>
      <div className="abd-sidebar">
        <header><Heading variant="heading-lg/semibold" color="text-strong">{t("UqnlQF")}</Heading>
          <Text variant="body-sm/medium" color="text-subtle">{t("62xU4E")}</Text></header>
        <div className="abd-list scroller-base scroller-thin">
          <BadgeTabs badges={owned} selected={selected} panelId={panelId} unread={unread} onSelect={select} />
          <BadgeTabs title={t("0YzU//")} badges={earnable} selected={selected} panelId={panelId} unread={unread} onSelect={select} />
        </div>
        <footer><Button variant="secondary" size="small" fullWidth disabled={acking} onClick={() => setCustomizing(true)}>{t("6CLLyH")}</Button></footer>
      </div>
      {selected && <BadgeDetails key={selected.badge_id} badge={selected} panelId={panelId} session={session} close={close}
        onGift={() => setGifting(true)} unread={unread && selected.has_updates === true}
        retry={ackFailure === selected.badge_id ? () => void select(selected) : undefined} />}
    </>}
  </Modal>;
}
