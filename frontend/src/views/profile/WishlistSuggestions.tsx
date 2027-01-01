import { useEffect, useMemo, useState } from "react";
import { Spinner, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, useLocale } from "@/i18n";
import { HeartOutlineIcon, XSmallIcon } from "@/icons";
import type { UserProfile } from "@/stores/actions/misc";
import { COLLECTIBLES_APPLICATION_ID } from "@/stores/actions/shop";
import { useMyWishlist, wishlistSuggestions } from "@/stores/actions/wishlist";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useGuilds } from "@/stores/guild";
import { useActivities } from "@/stores/presence";
import { setting, useUserSetting } from "@/stores/userSettings";
import { applicationIconURL } from "@/utils";
import { loadCommerceConfig, useCommerceStore } from "@/views/gameProfile/commerce/store";
import type { ProfileWishlist } from "./contentTypes";
import { profileWidgets } from "./profileContent";
import { ProductArt, type WishlistShop } from "./ProfileWishlist";
import { applyWishlistChange } from "./WishlistButton";
import { wishlistProducts, type WishlistProduct } from "./wishlistProducts";

export function useWishlistShops(owner: string, profile?: UserProfile, list?: ProfileWishlist) {
  const locale = useLocale();
  const activities = useActivities(owner);
  const guilds = useGuilds();
  const config = useCommerceStore((s) => s.config);
  const generation = useCommerceStore((s) => s.generation);
  const revision = useApplications((s) => s.revision);
  useEffect(() => { void loadCommerceConfig(); }, [owner, locale, generation]);
  const scope = useMemo(() => {
    const games = new Set(activities.map((activity) => activity.application_id));
    for (const { data } of profileWidgets(profile?.widgets)) {
      if ("games" in data) for (const game of data.games) games.add(game.game_id);
      if (data.type === "application") games.add(data.application_id);
    }
    const ids = [COLLECTIBLES_APPLICATION_ID];
    const destinations = [];
    for (const entry of config?.value?.storefronts ?? []) {
      const matches = games.has(entry.application_id) || !!entry.game_id && games.has(entry.game_id);
      if (matches) ids.push(entry.application_id);
      if (matches || guilds.some((guild) => guild.id === entry.guild_id) || list?.wishlist_items.some((item) => item.sku?.application_id === entry.application_id)) {
        destinations.push(entry);
      }
    }
    return { destinations, recommendationIds: config && config.state !== "loading" ? ids.sort().join(",") : undefined };
  }, [activities, profile?.widgets, guilds, config, list]);
  useEffect(() => {
    for (const entry of scope.destinations) void loadApplication(entry.application_id).catch(() => undefined);
  }, [scope]);
  const shops = useMemo(() => {
    const result = new Map<string, WishlistShop>();
    for (const entry of scope.destinations) {
      const app = getApplication(entry.application_id);
      const id = entry.game_id ?? app?.linked_games?.[0]?.id;
      if (app && id) result.set(id, { id, name: app.name, icon: app.icon ? applicationIconURL(app.id, app.icon, 32) : undefined });
    }
    return [...result.values()];
  }, [scope, revision]);
  return { shops, recommendationIds: scope.recommendationIds };
}

const discoveryId = DiscoveryContent.USER_PROFILE_WISHLIST_RECOMMENDATIONS;
const cooldown = 90 * 86_400_000;
type State = ReturnType<typeof useMyWishlist.getState>;

function Suggestion({ product, user, state }: { product: WishlistProduct; user: User; state: State }) {
  const [active, setActive] = useState(false);
  const [adding, setAdding] = useState(false);
  const reduced = useReducedMotion();
  async function add() {
    if (adding || state.pending) return;
    setAdding(true);
    await applyWishlistChange(state, { kind: "add", sku: product.row.sku_id });
    setAdding(false);
  }
  return <li><Tooltip text={product.name} labelChild={false}>
    <button type="button" className="up-wishCard wc-focus-ring" aria-label={t("xRjJBe", { productName: product.name })} aria-busy={adding || undefined}
      onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)} onFocus={() => setActive(true)} onBlur={() => setActive(false)}
      onClick={() => void add()}>
      <span className="up-wishArt" aria-hidden><ProductArt product={product} user={user} active={active} reduced={reduced} /></span>
      <span className="up-wishSuggestAdd" aria-hidden>{adding ? <Spinner /> : <HeartOutlineIcon size="lg" color="currentColor" />}</span>
    </button>
  </Tooltip></li>;
}

export function WishlistSuggestions({ state, user, applicationIds }: { state: State; user: User; applicationIds: string }) {
  const locale = useLocale();
  const dismissible = (state.list?.wishlist_items.length ?? 0) >= 3;
  const [stick, setStick] = useState(!dismissible);
  const [dismissing, setDismissing] = useState(false);
  const dismissedAt = useUserSetting(() => Number(setting("userContent", "recurringDismissibleContentStates", String(discoveryId), "lastDismissedAtMs") ?? 0));
  const showAfter = Date.parse(state.settings?.updatedAt ?? "") + cooldown;
  const due = useDiscoveryContent(discoveryId, Date.now() >= showAfter && dismissedAt <= showAfter && Date.now() >= dismissedAt + cooldown);
  const visible = !dismissing && (!dismissible || stick || due);
  const [products, setProducts] = useState<WishlistProduct[]>([]);
  useEffect(() => { if (!dismissible && !state.pending) setStick(true); }, [dismissible, state.pending]);
  useEffect(() => {
    let mounted = true;
    if (visible) void wishlistSuggestions(applicationIds.split(",")).then((data) => {
      if (mounted) setProducts(wishlistProducts(data, false));
    }).catch(() => { if (mounted) setProducts([]); });
    return () => { mounted = false; };
  }, [applicationIds, visible, user.id, state.session, locale]);
  if (!visible || !products.length) return null;
  const listed = new Set(state.list?.wishlist_items.map((item) => item.sku_id));
  const suggestions = products.filter((product) => !listed.has(product.row.sku_id)).slice(0, 8);
  if (!suggestions.length) return null;
  function dismiss() {
    setDismissing(true);
    setStick(false);
    void dismissDiscoveryContent(discoveryId).catch(() => {
      if (state.session !== useMyWishlist.getState().session) return;
      setStick(true);
      showToast(t("F8FvUy"), { kind: "error" });
    }).finally(() => setDismissing(false));
  }
  return <div className="up-wishSuggested">
    <div className="up-wishHeader"><Text variant="body-xs/normal" color="text-subtle">{t("+GB8Kt")}</Text>
      {dismissible && <button type="button" className="up-wishDismiss wc-focus-ring" aria-label={t("cpT0Cq")} onClick={dismiss}><XSmallIcon size="xs" /></button>}
    </div>
    <ul className="up-wishGrid">{suggestions.map((product) => <Suggestion key={product.row.sku_id} product={product} user={user} state={state} />)}</ul>
  </div>;
}
