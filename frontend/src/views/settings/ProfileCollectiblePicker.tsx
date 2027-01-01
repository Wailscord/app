import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar, Button, Heading, Modal, Spinner, Text, cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { DenyIcon, LockIcon, NitroWheelIcon, ShopIcon } from "@/icons";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { canWearPremium, fetchWearables, type Wearable, type WearKind } from "@/stores/actions/profileInventory";
import { itemImage, Kind } from "@/stores/actions/shop";
import { useLurkingStore } from "@/stores/lurking";
import { useStatus } from "@/stores/presence";
import { getCurrentUser, useCurrentUser, useUserStore } from "@/stores/user";
import { formatDate } from "@/utils/dates";
import { DMNameplate, useDMNameplateEligible } from "@/views/guilds/DMIdentity";
import { TagLabel } from "@/views/guilds/ServerTag";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { activeItem } from "@/views/profile/look";
import { effectSource } from "@/views/profile/profileEffectTimeline";
import { profileFrameLayout } from "@/views/profile/profileFrameLayout";
import { StyledName } from "@/views/profile/StyledName";
import { ProfilePreview, type PreviewProfile } from "./ProfilePreview";
import { previewWearable } from "./profileWear";
import { navigateSwatches } from "./ThemeGallery";
import { WearUpsell } from "./WearUpsell";
import "./profileCollectiblePicker.css";

interface PickerProps {
  kind: WearKind;
  preview: PreviewProfile;
  selected: string | null;
  apply(value: Wearable | null): void;
  close(): void;
  shop(id?: string): void;
}

const slots = {
  [Kind.decoration]: { title: "HykynS", owned: "VqmVqE", unlock: "q0PlFn", renew: "7vkeu5" },
  [Kind.effect]: { title: "/6nv6N", owned: "9x1v/p", unlock: "melduy", renew: "1UPza/" },
  [Kind.nameplate]: { title: "BwdeM1", owned: "WfGV52", unlock: "07vM9p", renew: "nD78oa" },
  [Kind.frame]: { title: "oTSa/q", owned: "9eZ4aO", unlock: "iu352Z", renew: "RPIwEb" },
} as const;

function DecorationPreview({ profile, name }: { profile: PreviewProfile; name?: string }) {
  const status = useStatus(profile.user.id);
  const avatar = { src: profile.avatar, decoration: profile.decoration };
  const label = name ? t("Do2lxE", { a11y_text: name }) : profile.decoration ? t("lqaIxI") : t("7hRBmC");
  return <div className="wearAvatars">
    <div><Avatar {...avatar} size={120} aria-label={label} /></div>
    <div>{([40, 32, 40, 32] as const).map((size, index) => <Avatar {...avatar} key={index} size={size} aria-hidden
      status={index < 2 ? undefined : status === "invisible" ? "offline" : status} />)}</div>
  </div>;
}

function NameplatePreview({ profile, animate }: { profile: PreviewProfile; animate: boolean }) {
  const { user, name, avatar, decoration, tag, styles, guildId } = profile;
  const active = useDMNameplateEligible(user, true);
  const plate = active && user.collectibles?.nameplate;
  const label = plate ? t("95pCSf", { a11y_text: plate.label }) : t("SZeUdR");
  const neighbor = <div className="wearNeighbor" aria-hidden />;
  return <div className="wearMemberList" role="img" aria-label={label}>
    {neighbor}{neighbor}
    <div className="wearMember dm_interactiveSelected">
      <DMNameplate user={user} active={active} animate={animate} />
      <div className="dmtext_layout">
        <Avatar src={avatar} size={32} decoration={decoration} aria-hidden />
        <StyledName className="wearMemberName" name={name} styles={styles} effects={!guildId} preview animated />
        {tag && <TagLabel tag={tag} />}
      </div>
    </div>
    {neighbor}{neighbor}
  </div>;
}

function Details({ kind, choice, locked }: { kind: WearKind; choice: Wearable; locked: boolean }) {
  const { name, premium, owned, expires } = choice;
  const hint = locked ? t(owned ? slots[kind].renew : slots[kind].unlock)
    : !owned ? t(premium ? "hmyYK8" : "fEGjVQ") : premium ? t("nKdAlO") : null;
  return <div className={cx("wearDetails", premium && "wearNitro")}>
    <Heading level={3} variant="heading-sm/semibold">{premium && <NitroWheelIcon size="xs" />}{name}</Heading>
    {hint && <Text variant="body-sm/normal">{hint}</Text>}
    {Number.isFinite(expires) && <Text variant="footnote/normal" color="text-muted">{t("eZSTa5", { date: formatDate(expires, "LLL") })}</Text>}
  </div>;
}

function Artwork({ choice, animate }: { choice: Wearable; animate: boolean }) {
  const { item } = choice;
  const [failed, setFailed] = useState<string[]>();
  function unavailable(key: string) {
    setFailed((prev) => [...(prev ?? []), key]);
  }
  if (item.type === Kind.frame) {
    const layers = profileFrameLayout(item, false)?.layers.filter((layer) => !layer.responsive && !failed?.includes(layer.id));
    if (layers?.length) return <span className="wearFrame" aria-hidden>
      {layers.map((layer) => <img key={layer.id} loading="lazy" src={itemImage(item, false, layer.id)} alt=""
        onError={() => unavailable(layer.id)} data-anchor={layer.anchor} data-order={layer.order} data-layer={layer.type} />)}
    </span>;
  }
  const thumbnail = item.type === Kind.effect
    ? effectSource(item.thumbnailPreviewSrc) ?? effectSource(item.reducedMotionSrc) ?? effectSource(item.staticFrameSrc)
    : animate ? itemImage(item, true) : undefined;
  const src = thumbnail && !failed?.includes(thumbnail) ? thumbnail : itemImage(item, false);
  if (!src || failed?.includes(src)) return <Text tag="span" lineClamp={2} variant="body-xs/normal">{choice.name}</Text>;
  return <img key={src} src={src} loading="lazy" alt="" onError={() => unavailable(src)} />;
}

const Tile = memo(function Tile({ choice, checked, entitled, motion, select }: {
  choice: Wearable; checked: boolean; entitled: boolean; motion: boolean; select(id: string): void;
}) {
  const { item, premium, owned, name } = choice;
  const [active, setActive] = useState(false);
  const nitro = premium && !entitled;
  const badge = nitro ? t("X3Ekj8") : !owned ? t("Ac5fm1") : undefined;
  const animate = motion && (item.type === Kind.decoration || item.type === Kind.nameplate);
  return <button type="button" className="wearTile wc-focus-ring" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
    aria-label={name} aria-description={badge} title={name} onClick={() => select(item.sku_id)}
    onMouseEnter={animate ? () => setActive(true) : undefined} onMouseLeave={animate ? () => setActive(false) : undefined}
    onFocus={animate ? () => setActive(true) : undefined} onBlur={animate ? () => setActive(false) : undefined}>
    <Artwork choice={choice} animate={animate && active} />
    {badge && <span className="wearBadge" aria-hidden>{nitro ? <NitroWheelIcon size="xs" /> : <LockIcon size="xxs" />}</span>}
  </button>;
});

function useWearables(kind: WearKind) {
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => mounted.current));
  const [inventory, setInventory] = useState<Wearable[] | "failed">();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let canceled = false;
    void fetchWearables(session, kind).then((items) => {
      if (!canceled && mounted.current) setInventory(items);
    }, () => {
      if (!canceled && mounted.current) setInventory("failed");
    });
    return () => { canceled = true; };
  }, [session, kind, attempt]);
  function retry() { setInventory(undefined); setAttempt((n) => n + 1); }
  return { inventory, session, retry, onClosing: () => { mounted.current = false; } };
}

function Picker({ kind, preview, selected, apply, close, shop, entitled, subscriber }: PickerProps & {
  entitled: boolean; subscriber: boolean;
}) {
  const { inventory, session, retry, onClosing } = useWearables(kind);
  const [pending, select] = useState(selected);
  const list = useRef<HTMLDivElement>(null), motion = !useReducedMotion();
  const now = Date.now();
  let deadline = Infinity;
  const groups: Wearable[][] = [[], [], []];
  let choice: Wearable | null | undefined = pending === null ? null : undefined;
  if (Array.isArray(inventory)) for (const entry of inventory) {
    if (entry.expires <= now) continue;
    deadline = Math.min(deadline, entry.expires);
    groups[entry.premium ? 1 : entry.owned ? 0 : 2].push(entry);
    if (entry.item.sku_id === pending) choice = entry;
  }
  useDeadline(deadline);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });
  }, [inventory, pending]);
  const profile = useMemo(() => choice === undefined ? preview : previewWearable(preview, kind, choice), [preview, kind, choice]);
  const locked = !!choice?.premium && !entitled;
  const labels = [t(slots[kind].owned), t("TiLCgw"), t("1vbbee")], title = t(slots[kind].title);
  const unchanged = selected === pending;
  const decoration = preview.mainUser?.avatar_decoration_data;
  const useDefault = preview.guildId && (kind !== Kind.decoration || !!decoration?.asset && !!activeItem(decoration, kind, now));

  const cancel = locked && kind !== Kind.frame ? <WearUpsell kind={kind} onClose={close} /> : <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>;
  function confirm() {
    if (choice === undefined || unchanged) return;
    try { session.assertCurrent(); } catch { close(); return; }
    const user = getCurrentUser();
    if (!user || (choice && (!choice.owned || choice.expires <= Date.now() || (choice.premium && !canWearPremium(user))))) return;
    apply(choice);
    close();
  }

  const footer = <>
    {cancel}{locked ? <Button icon={NitroWheelIcon} onClick={() => { close(); openNitroPurchase(); }}>{t(subscriber ? "KXLX7l" : "pj0XBN")}</Button>
      : choice && !choice.owned ? <Button onClick={() => shop(choice.item.sku_id)}>{t("fYfGgK")}</Button>
      : <Button disabled={unchanged || choice === undefined} onClick={confirm}>{t("Jh8fJz")}</Button>}
  </>;
  return <Modal title={title} size="large" className={cx("profileCollectiblePicker", kind === Kind.nameplate ? "wearPlatePicker"
    : kind === Kind.decoration ? "wearDecorationPicker" : "wearProfilePicker")} footer={footer} onClose={close}
    onClosing={onClosing}>
    <div className="wearInventory scroller-base scroller-thin" ref={list} role="radiogroup" aria-label={title} onKeyDown={navigateSwatches}>
      {groups.map((entries, index) => index > 0 && !entries.length ? null : <section key={index}>
        <Text tag="h3" color="text-strong" variant={kind === Kind.decoration ? "heading-sm/semibold" : kind === Kind.nameplate ? "body-md/medium" : "heading-sm/medium"}>{labels[index]}</Text>
        <div className="wearGrid">
          {index === 0 && <>
            <button type="button" className="wearControl wc-focus-ring" role="radio" aria-checked={pending === null}
              tabIndex={choice ? -1 : 0} onClick={() => select(null)}>
              <DenyIcon size="md" /><Text tag="span" color="currentColor" variant="body-xs/normal">{t(useDefault ? "CHf9iJ" : "PoWNfe")}</Text>
            </button>
            <button type="button" className="wearControl wc-focus-ring" onClick={() => shop()}>
              <ShopIcon size="md" /><Text tag="span" color="currentColor" variant="body-xs/normal">{t("pWG4ze")}</Text>
            </button>
          </>}
          {entries.map((entry) => <Tile key={entry.item.sku_id} choice={entry} checked={entry === choice}
            select={select} entitled={entitled} motion={motion} />)}
        </div>
      </section>)}
      {inventory === undefined && <Spinner type="spinningCircle" aria-label={t("pfChQr")} />}
      {inventory === "failed" && <div className="wearError">
        <Text role="alert" color="text-feedback-critical">{t("XoiBXs")}</Text>
        <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>
      </div>}
    </div>
    <div className="wearPreview">
      {kind === Kind.decoration ? <DecorationPreview profile={profile} name={choice?.name} />
        : kind === Kind.nameplate ? <NameplatePreview profile={profile} animate={motion} />
        : <ProfilePreview profile={profile} compact example />}
      <div aria-live="polite" aria-atomic>
        {choice && <Details kind={kind} choice={choice} locked={locked} />}
        {!unchanged && choice === undefined && <Text color="text-feedback-critical">{t("//8UqT")}</Text>}
      </div>
    </div>
  </Modal>;
}

export function ProfileCollectiblePicker(props: PickerProps) {
  const user = useCurrentUser();
  const auth = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  const generation = useAccountSecurityGeneration();
  const [opened] = useState(generation);
  const current = connected && auth && user?.id === props.preview.user.id && generation === opened;
  const { close } = props;
  useLayoutEffect(() => { if (!current) close(); }, [current, close]);
  return current && user ? <Picker key={`${props.kind}:${props.preview.guildId ?? ""}`} {...props}
    entitled={canWearPremium(user)} subscriber={!!user.premium_type} /> : null;
}
