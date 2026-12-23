import { canOpenGameProfile } from "@/discord/games";
import { getLocale, t } from "@/i18n";
import { getCachedGame } from "@/stores/actions/statusGames";
import { codedLinkSession } from "@/stores/codedLinks";
import { hostingEnabled } from "@/stores/gameServerAccess";
import { currentOwnedGameServer, refreshOwnedGameServers, useOwnedGameServers, type OwnedGameServer } from "@/stores/ownedGameServers";
import { getCurrentUser } from "@/stores/user";
import { billingSessionId } from "@/views/billing/data";
import type { HostingOrder } from "@/views/billing/HostingCheckout";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { hostingCatalog, hostingRegions, shopDiscount, type HostedGame, type HostingPlan } from "./catalog";

export function validServerName(value: string) {
  return !!value.trim() && value.length <= 32 && !/[/\\\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(value);
}

export function editableOwner(original: OwnedGameServer) {
  const row = useOwnedGameServers.getState().servers.find((s) => s.id === original.id);
  if (row && currentOwnedGameServer(row) && row.game_id === original.game_id && row.sku_id === original.sku_id &&
    row.subscription_id && row.subscription_id === original.subscription_id && row.region_id === original.region_id &&
    (row.status === "online" || row.status === "offline" || row.status === "sleeping")) return row;
}

export function hostingOrder(game: HostedGame, plan: HostingPlan, name: string, region: string, owner: OwnedGameServer | undefined,
  mounted: () => boolean): HostingOrder {
  const account = getCurrentUser()?.id, session = billingSessionId(), locale = getLocale(), login = codedLinkSession();
  const discount = shopDiscount(getCurrentUser());
  const planGroup = game.plans.map((row) => row.id);
  const from = owner ? planGroup.indexOf(owner.sku_id) : -1;
  const to = game.plans.indexOf(plan);
  if (!account || to < 0 || !validServerName(name) || !region || owner && (!owner.subscription_id || owner.game_id !== game.gameId ||
    owner.region_id !== region || from < 0 || from === to)) throw new Error(t("teWe5G"));
  const current = () => {
    const user = getCurrentUser(), record = getCachedGame(game.gameId);
    return mounted() && !login.aborted && hostingEnabled() && session === billingSessionId() && user?.id === account &&
      !hidePersonalInformation(useStreamerMode.getState()) && getLocale() === locale && discount === shopDiscount(user) &&
      !!record && canOpenGameProfile(record, user.nsfw_allowed);
  };
  function canSubmit() {
    if (!current()) return false;
    const { status, servers, maxServers } = useOwnedGameServers.getState();
    return status === "ready" && (owner ? editableOwner(owner)?.name === name : servers.length < maxServers);
  }
  async function revalidate() {
    if (!canSubmit()) throw new Error(t("teWe5G"));
    const [games, availability] = await Promise.all([hostingCatalog(locale), hostingRegions(), refreshOwnedGameServers()]);
    const product = games.find((row) => row.id === game.id && row.gameId === game.gameId);
    const next = product?.plans[to];
    if (!canSubmit() || availability.disabled || !owner && !availability.regions.some((r) => r.id === region && r.enabled === true) ||
      !product || product.name !== game.name || product.plans.length !== planGroup.length || product.plans.some((p, i) => p.id !== planGroup[i]) ||
      !next || next.name !== plan.name || next.amount !== plan.amount || next.nitro !== plan.nitro || next.currency !== plan.currency ||
      next.cpu !== plan.cpu || next.players !== plan.players || next.memory !== plan.memory || next.unit !== plan.unit) throw new Error(t("UqJCz6"));
  }
  return { account, session, gameId: game.gameId, gameName: game.name, skuId: plan.id, planName: plan.name, planGroup,
    amount: discount ? plan.nitro ?? plan.amount : plan.amount, currency: plan.currency, serverName: owner ? "" : name, regionId: owner ? "" : region,
    active: owner?.subscription_id ? { subscriptionId: owner.subscription_id, serverId: owner.id, skuId: owner.sku_id, upgrade: to > from } : undefined,
    current, canSubmit, revalidate };
}
