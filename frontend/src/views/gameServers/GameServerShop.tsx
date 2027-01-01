import { useCallback, useEffect, useState } from "react";
import { Anchor, Button, Heading, Scroller, Spinner, Text } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { t, useLocale } from "@/i18n";
import { CloudUploadIcon, DownloadIcon, HourglassIcon, NitroWheelIcon, ShieldIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useHostingEnabled } from "@/stores/gameServerAccess";
import { useLurkingStore } from "@/stores/lurking";
import { refreshOwnedGameServers, useOwnedGameServers } from "@/stores/ownedGameServers";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { billingMoney } from "@/views/billing/data";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { hostingCatalog, shopDiscount, type HostedGame } from "./catalog";
import { HostingSetup, type SetupTarget } from "./HostingSetup";
import { OwnedServers } from "./OwnedServers";
import "./hosting.css";

const perks = [[DownloadIcon, "GJNQYz"], [CloudUploadIcon, "pTinR2"], [ShieldIcon, "s0N1nM"], [HourglassIcon, "NzrGEi"]] as const;
const banner = "https://cdn.discordapp.com/media/v1/game-server-hosting/13f34bed9188684e615569a51799072fa7e89d36347707a26809a5d9b9586beb";

function HostingHero({ discount }: { discount: boolean }) {
  return <>
    {!discount && <div className="hostingUpsell theme-dark"><Text variant="body-md/medium" color="text-subtle"><NitroWheelIcon size="xs" />{t("8HAQUb")}</Text>
      <Button variant="expressive" icon={NitroWheelIcon} size="small" onClick={openNitroPurchase}>{t("pj0XBN")}</Button></div>}
    <div className="hostingBanner" aria-hidden style={{ backgroundImage: `url("${proxied(banner)}")` }} />
    <header className="hostingHero">
      <div><Heading variant="heading-xxl/semibold">{t("F5W36W")}</Heading>
        <Text variant="body-md/medium" color="text-subtle">{t("xMpGuO")} <Anchor href="https://support.discord.com/hc/en-us/articles/35370817986839-Game-Servers">{t("AnZeUS")}</Anchor></Text>
      </div>
      <div className="hostingPerks">{perks.map(([Icon, key]) => <span key={key}><Icon size={14} /><Text variant="body-xs/semibold" color="text-subtle">{t(key)}</Text></span>)}</div>
    </header>
  </>;
}

function GameCard({ game, open }: { game: HostedGame; open(): void }) {
  const user = useCurrentUser(), record = useGameRecord(game.gameId);
  if (record && !canOpenGameProfile(record, user?.nsfw_allowed)) return null;
  const cover = gameAssetURL(game.gameId, record?.media?.cover, 256);
  const { amount, nitro, currency } = game.cheapest;
  const discount = shopDiscount(user);
  return <button type="button" className="hostingGame wc-focus-ring" onClick={open}>
    {cover && <img className="hostingBackdrop" src={cover} alt="" draggable={false} />}
    <span className="hostingCover">{cover ? <img src={cover} alt="" draggable={false} /> : game.name}</span>
    <span className="hostingGameInfo">
      <Text variant="body-md/medium" color="text-strong" lineClamp={1}>{game.name}</Text>
      <span className="hostingPrice"><span>{discount && <NitroWheelIcon size="sm" />}
        <Text variant="body-md/semibold" color="text-strong">{billingMoney(discount ? nitro ?? amount : amount, currency)}+</Text>
        <Text variant="body-xs/semibold" color="text-muted">{t("SFUhDi")}</Text>
      </span></span>
    </span>
    <span className="hostingView">{t("NurDjc")}</span>
  </button>;
}

function Storefront({ search }: { search: string }) {
  const locale = useLocale();
  const discount = shopDiscount(useCurrentUser());
  const hidden = useStreamerMode(hidePersonalInformation);
  const catalog = useShopRequest(useCallback((signal: AbortSignal) => hostingCatalog(locale, signal), [locale]));
  const { servers, status } = useOwnedGameServers();
  const [target, setTarget] = useState<SetupTarget>();
  const [highlight, setHighlight] = useState<string>();
  const refresh = useCallback(() => {
    if (!hidden) void refreshOwnedGameServers().catch(() => { });
  }, [hidden]);
  useEffect(refresh, [refresh]);
  useEffect(() => {
    if (hidden) { setTarget(undefined); return; }
    const params = new URLSearchParams(search), id = params.get("game_server_game_id");
    if (!id || !catalog.data) return;
    const game = catalog.data.find((entry) => entry.gameId === id);
    if (!game) return;
    setTarget({ game });
    params.delete("game_server_game_id");
    navigate(`/shop?${params}`, { replace: true });
  }, [catalog.data, hidden, search]);
  const owned = !hidden && status === "ready" && !!servers.length;
  function completed() {
    setTarget(undefined);
    const rows = useOwnedGameServers.getState().servers;
    setHighlight(target?.owner?.id ?? rows.findLast((s) => s.game_id === target?.game.gameId)?.id);
  }
  return <Scroller className="hostingShop">
    <HostingHero discount={discount} />
    {owned && <OwnedServers servers={servers} games={catalog.data} open={setTarget} highlight={highlight} />}
    {(!hidden && status === "error" || catalog.failed || !catalog.data?.length && !catalog.loading) ? <div role="alert" className="hostingError">
      <img src={assetURL("9afc0a2d5f56c719.svg")} alt="" />
      <Heading variant="heading-xl/semibold">{t("i5SQ74")}</Heading><Text variant="body-md/normal" color="text-muted">{t("F8FvUy")}</Text>
      <Button onClick={() => { catalog.retry(); refresh(); }}>{t("+hivLW")}</Button>
    </div> : <section className="hostingSection">
      {owned && <Heading variant="heading-lg/semibold">{t("+aRmAc")}</Heading>}
      {hidden && <Text role="status">{t("Br1ls3")}</Text>}
      <div className="hostingGrid" aria-busy={catalog.loading} inert={hidden}>
        {catalog.loading ? Array.from({ length: 10 }, (_, i) => <div key={i} className="hostingGame skeleton" aria-hidden><span /><span /></div>) :
          catalog.data?.map((game) => <GameCard key={game.id} game={game} open={() => setTarget({ game })} />)}
      </div>
    </section>}
    {target && !hidden && <HostingSetup key={target.owner?.id ?? target.game.id} target={target} onClose={() => setTarget(undefined)} onComplete={completed} />}
  </Scroller>;
}

export function GameServerShop({ search }: { search: string }) {
  const allowed = useHostingEnabled(), auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.generation);
  const connected = useLurkingStore((s) => s.connected && !!s.sessionId);
  const locale = useLocale();
  if (!allowed || !auth || !connected) return <Spinner />;
  return <Storefront key={`${generation}:${auth.hash}:${locale}`} search={search} />;
}
