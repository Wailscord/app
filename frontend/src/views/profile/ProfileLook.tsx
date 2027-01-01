import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ContextMenu, Spinner, Text, TextBadge, type MenuEntry } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Member, User } from "@/discord/types";
import { t, useLocale, type MessageKey } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { Kind, type ShopSelection } from "@/stores/actions/shop";
import { codedLinkSession } from "@/stores/codedLinks";
import { loadCardOwnership, useCollectibleCards, watchCollectible } from "@/stores/collectibleCards";
import { useExperimentBucket } from "@/stores/experiments";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useUser, useUserStore } from "@/stores/user";
import { useLocalPrefs } from "@/views/settings/prefs";
import { equippedItems, styleDescription, styleSource, type Equipped, type StyleSource } from "./look";
import { openPeopleModal } from "./modalHost";
import { StyledName } from "./StyledName";
import type { ProfileData } from "./useProfileData";
import "@/screens/AppShell/Shop.css";
import "./profileLook.css";

const StandaloneEditor = lazy(async () => ({ default: (await import("@/views/settings/NameStyleEditor")).StandaloneNameEditor }));
const ProductDetails = lazy(async () => ({ default: (await import("@/screens/AppShell/ShopProductDetails")).ProductDetails }));

function tryOn(source: StyleSource, signal: AbortSignal) {
  const prefs = useLocalPrefs.getState();
  if (signal.aborted || isBlockedOrIgnored(source.owner.id) || !prefs.displayNameStylesEnabled || prefs.highContrastMode) return;
  openPeopleModal((close) => <Suspense fallback={null}><StandaloneEditor source={source} signal={signal} close={close} /></Suspense>);
}

function useStyleSource(user?: User, member?: Member) {
  const viewer = useUserStore((s) => s.currentUserId);
  const enabled = useLocalPrefs((s) => s.displayNameStylesEnabled && !s.highContrastMode);
  const bucket = useExperimentBucket("2026-09-try-display-name-style");
  const current = useUser(enabled && (bucket === 1 || bucket === 2) ? user?.id : null);
  return styleSource(viewer, current ?? user, member, bucket, enabled);
}

function styleLabel(beta: boolean) {
  return <span className="profileLookLabel">{t("NJLgMs")}{beta && <TextBadge>{t("oW0eUd")}</TextBadge>}</span>;
}

function topItem(source: StyleSource, signal: AbortSignal, beta: boolean): MenuEntry {
  return { type: "item", id: "try-display-name-style", label: styleLabel(beta), icon: NitroWheelIcon, action: () => tryOn(source, signal) };
}

export function useTryStyleItem(user: User, member?: Member) {
  const source = useStyleSource(user, member);
  return source?.placement === "top" ? topItem(source, codedLinkSession(), false) : undefined;
}

function lookRow(art: ReactNode, label: string, detail: ReactNode) {
  return <div className="profileLookRow"><div className="profileLookArt" aria-hidden>{art}</div>
    <div><Text variant="body-sm/semibold">{label}</Text><Text variant="body-xs/normal" color="text-subtle">{detail}</Text></div>
  </div>;
}

function styleGroup(source: StyleSource, signal: AbortSignal): MenuEntry {
  return { type: "group", label: styleLabel(true), items: [{ type: "item", id: "try-display-name-style-row",
    label: lookRow(<StyledName name="Gg" styles={source.style} />, styleDescription(source.style),
      <><NitroWheelIcon size="xs" /> {t("M4qsJL")}</>), action: () => tryOn(source, signal) }] };
}

export function useProfileLook(data: ProfileData, modal: boolean) {
  const source = useStyleSource(data.user, data.member);
  const separate = useExperimentBucket("2026-11-shop-this-look-full-profile-button") === 1;
  const hidden = data.ignored || data.relationship?.type === 2 || data.isSelf;
  const items = hidden ? [] : equippedItems(data);
  const button = !hidden && modal && separate && (!!items.length || source?.placement === "submenu");
  return { items, userId: data.user?.id, source: hidden ? undefined : source, button, signal: codedLinkSession() };
}

type Look = ReturnType<typeof useProfileLook>;
const categories: Record<Equipped["kind"], MessageKey> = {
  [Kind.decoration]: "7v0T9P", [Kind.nameplate]: "x5CoXR", [Kind.effect]: "wR5wOo", [Kind.frame]: "GWrZOd",
};

function LookDetails({ selection, signal, close }: { selection: ShopSelection; signal: AbortSignal; close(): void }) {
  const owned = useCollectibleCards((s) => s.owned);
  useEffect(() => {
    if (signal.aborted) { close(); return; }
    void loadCardOwnership();
    signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [signal, close]);
  if (signal.aborted) return null;
  return <Suspense fallback={null}><ProductDetails selection={selection} owned={owned} onClose={close}
    onOwnershipChange={() => { void loadCardOwnership(true); }} /></Suspense>;
}

function useLookProducts(items: Equipped[], signal: AbortSignal): MenuEntry[] {
  const locale = useLocale();
  const [unavailable, setUnavailable] = useState<Set<string>>();
  useCollectibleCards((s) => items.length ? s.v : 0);
  const cache = useCollectibleCards.getState();
  const rows: MenuEntry[] = [];
  let deadline = Infinity;
  for (const { id, kind } of items) {
    const entry = locale === cache.locale ? cache.entries.get(id) : undefined;
    if (!entry || entry.expires <= Date.now()) {
      if (!unavailable?.has(id)) rows.push({ type: "item", id: `loading-${id}`, label: <Spinner />, disabled: true });
      continue;
    }
    deadline = Math.min(deadline, entry.expires);
    const selection = entry.selection;
    if (!selection) continue;
    const product = selection.product.variants?.find((row) => row.sku_id === id) ?? selection.product;
    if (product.type !== kind || product.sku_id !== id) continue;
    rows.push({ type: "item", id: `shop-this-look-${id}`, label: lookRow(<ShopPreview product={product} />, product.name, t(categories[kind])),
      action: () => {
        if (signal.aborted || entry.expires <= Date.now() || useCollectibleCards.getState().entries.get(id) !== entry) return;
        openPeopleModal((close) => <LookDetails selection={selection} signal={signal} close={close} />);
      } });
  }
  useDeadline(deadline);
  useEffect(() => {
    if (signal.aborted) return;
    const stops: (() => void)[] = [];
    let blocked: Set<string> | undefined;
    for (const { id } of items) {
      const stop = watchCollectible(id, () => !signal.aborted);
      if (stop) stops.push(stop);
      else if (!useCollectibleCards.getState().entries.has(id)) (blocked ??= new Set()).add(id);
    }
    setUnavailable(blocked);
    return () => { for (const stop of stops) stop(); };
  }, [items, signal, locale, deadline]);
  return rows;
}

export function ProfileLookMenu({ look, close, standalone = false, before, after, switchProfile }: {
  look: Look; close(): void; standalone?: boolean; before?: MenuEntry; after?: MenuEntry; switchProfile?: MenuEntry;
}) {
  const { signal, button, userId } = look;
  const hidden = useRelationshipStore(() => !userId || isBlockedOrIgnored(userId));
  const enabled = useLocalPrefs((s) => s.displayNameStylesEnabled && !s.highContrastMode);
  const source = enabled && !hidden ? look.source : undefined;
  const showLook = !hidden && (standalone || !button);
  const products = useLookProducts(showLook ? look.items : noItems, signal);
  const items: MenuEntry[] = [];
  const contents: MenuEntry[] = [];
  if (before) items.push(before);
  if (switchProfile) items.push(switchProfile);
  if (source?.placement === "top" && !standalone) items.push(topItem(source, signal, true));
  if (source?.placement === "submenu" && showLook) contents.push(styleGroup(source, signal));
  if (products.length) contents.push({ type: "group", items: products });
  if (standalone) items.push(...contents);
  else if (contents.length) items.push({ type: "item", id: "shop-this-look", label: t(source?.placement === "submenu" ? "2PKrQO" : "xNdRDO"), children: contents });
  if (after) items.push(after);
  const empty = !items.length;
  useEffect(() => {
    if (empty || signal.aborted) { close(); return; }
    signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [signal, close, empty]);
  if (empty || signal.aborted) return null;
  return <ContextMenu className="profileLookMenu" onClose={close} aria-label={t(standalone ? "xNdRDO" : "AXIHpV")} items={items} />;
}

const noItems: Equipped[] = [];
