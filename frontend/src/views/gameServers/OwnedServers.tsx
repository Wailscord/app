import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Text, Tooltip, TextButton } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { showToast } from "@/extensions/registry";
import { getLocale, t, type MessageKey } from "@/i18n";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon, LinkExternalSmallIcon, SettingsIcon, ShareIcon } from "@/icons";
import { gameServerShareURL } from "@/markdown/gameServers";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { useGameRecord } from "@/stores/actions/statusGames";
import { gameServerConsent } from "@/stores/discovery";
import { currentOwnedGameServer, refreshOwnedGameServers, wakeGameServer, type OwnedGameServer } from "@/stores/ownedGameServers";
import { useCurrentUser } from "@/stores/user";
import { GameServerConnect } from "@/views/chat/accessories/GameServerConnect";
import "@/views/chat/accessories/gameServerEmbeds.css";
import { gameAssetURL } from "@/views/gameProfile/media";
import { ShareEmbed } from "@/views/sdkTools/EmbedBuilder";
import type { GameServerForward } from "@/views/sdkTools/sendEmbed";
import { openSettings, useSettingsModal } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { HostedGame } from "./catalog";
import type { SetupTarget } from "./HostingSetup";
import { editableOwner } from "./order";
import { hostingMemberships, ownerShare, providerPanel, type HostingMembership } from "./owner";

const labels = new Map<string, MessageKey>([
  ["online", "60kAzo"], ["offline", "Ys/RrB"], ["sleeping", "y0z8ZO"], ["suspended", "G2SwcG"], ["startup_failed", "7C9Z3s"],
  ["missing_stock", "+a5G2l"], ["provider_errored", "6g/oji"], ["deleted", "Z1NZwX"], ["starting", "SgjaXI"],
]);

function ServerStatus({ status }: { status: string }) {
  const key = labels.get(status);
  const critical = ["startup_failed", "missing_stock", "provider_errored", "deleted"].includes(status);
  return <Text variant="body-sm/medium" className="hostingStatus" data-dot={critical || status === "online"} color={status === "online" ? "text-feedback-positive" : critical ? "text-feedback-critical" : "text-muted"}>
    {key ? t(key) : "\u2014"}</Text>;
}

function ServerActions({ server, join, current }: { server: OwnedGameServer; join: ReactNode; current(): boolean }) {
  const [busy, setBusy] = useState(false);
  const panel = providerPanel(server);
  const resolve = server.status === "startup_failed" || server.status === "missing_stock";
  async function run() {
    if (!current() || busy) return;
    setBusy(true);
    try {
      if (server.status === "sleeping") await wakeGameServer(server);
      else await refreshOwnedGameServers();
    } catch { if (current()) showToast(t("+gWbn7"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  const check = (event: React.MouseEvent) => { if (!current()) event.preventDefault(); };
  const title = t(resolve ? "gWMqnI" : "tkbVdf");
  const view = panel ? <Anchor className={`hostingPanel wc-focus-ring${resolve ? " resolve" : ""}`} href={panel} onClick={check}>
    {title}<LinkExternalSmallIcon size="sm" /></Anchor> :
    <Button variant="secondary" disabled icon={LinkExternalSmallIcon} iconPosition="end">{title}</Button>;
  if (server.status === "provider_errored") return <footer>
    <Anchor className="hostingPanel wc-focus-ring" href={panel ? `${panel.split(/[?#]/)[0].replace(/\/$/, "")}/support` : "https://discord.shockbyte.com/support"} onClick={check}>{t("bBkeMs")}</Anchor>
    <Button variant="secondary" onClick={run} submitting={busy}>{t("BLEx3k")}</Button>
  </footer>;
  return <footer>{server.status === "sleeping" ? <Button variant="secondary" onClick={run} submitting={busy}>{t("TMzy7d")}</Button> :
    !resolve && server.status !== "suspended" && server.status !== "deleted" && join}{view}</footer>;
}

function OwnedCard({ server, game, subscription, open, highlight }: {
  server: OwnedGameServer; game?: HostedGame; subscription?: HostingMembership; open(target: SetupTarget): void; highlight: boolean;
}) {
  const user = useCurrentUser(), record = useGameRecord(server.game_id);
  const allowed = !!record && canOpenGameProfile(record, user?.nsfw_allowed);
  const cover = gameAssetURL(server.game_id, allowed ? record.media?.cover : undefined, 256);
  const gameName = allowed ? record.name : "";
  const [forward, setForward] = useState<GameServerForward>();
  const publicFields = useMemo(() => ownerShare(server), [server]);
  const current = useCallback(() => currentOwnedGameServer(server) && !hidePersonalInformation(useStreamerMode.getState()), [server]);
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (highlight) card.current?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }, [highlight]);
  const label = subscription?.status === 3 ? "3aEgK6" : subscription?.pending ? "KFSA3M" : undefined;
  const editable = allowed && game && subscription && editableOwner(server);
  function header(share: () => void) {
    return <header className="hostingTitle">
      <span className="gameServerTile">{cover ? <img src={cover} alt="" /> : gameName}</span>
      <div><Text variant="body-md/semibold" lineClamp={1}>{server.name}</Text>
        <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{[gameName, server.plan_name].filter(Boolean).join("  •  ")}</Text>
        {label && subscription && <Text variant="body-sm/medium" color="text-feedback-critical">{t(label, { date: new Date(subscription.end).toLocaleDateString(getLocale()) })}</Text>}
      </div>
      <div className="hostingControls">
        <Tooltip text={t("RDE0Sc")}><Button variant="icon-only" icon={ShareIcon} size="tiny" aria-label={t("RDE0Sc")} disabled={!publicFields || !current()} onClick={share} /></Tooltip>
        <Tooltip text={t("feUiM/")}><Button variant="icon-only" icon={SettingsIcon} size="tiny" aria-label={t("feUiM/")} disabled={!editable}
          onClick={() => { if (game && subscription && current() && editableOwner(server)) open({ game, owner: server, subscription }); }} /></Tooltip>
      </div>
    </header>;
  }
  return <article ref={card} className={highlight ? "hostingOwned highlighted" : "hostingOwned"} aria-label={server.name}>
    {cover && <img className="hostingBackdrop" src={cover} alt="" />}
    <GameServerConnect current={current} cover={cover} server={publicFields ?? { name: server.name, game_id: server.game_id }} owner={{
      header, players: `${server.players_count ?? 0}/${server.max_players_count ?? 0}`, status: <ServerStatus status={server.status} />,
      footer: (join) => <ServerActions server={server} current={current} join={join} />,
      share: () => {
        if (!publicFields || !current() || !gameServerConsent()) return;
        setForward({ server: publicFields, gameName, cover, url: gameServerShareURL(publicFields), current: () => current() && gameServerConsent() });
      },
    }} />
    {forward?.current() && <ShareEmbed share={forward} onClose={() => setForward(undefined)} />}
  </article>;
}

function loadMemberships(signal: AbortSignal) { return hostingMemberships(() => !signal.aborted); }

export function OwnedServers({ servers, games, open, highlight }: {
  servers: readonly OwnedGameServer[]; games?: HostedGame[]; open(target: SetupTarget): void; highlight?: string;
}) {
  const settings = useSettingsModal((s) => s.open);
  const subscriptions = useShopRequest(settings ? null : loadMemberships);
  const scroller = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(false), [right, setRight] = useState(false);
  function measure() {
    const node = scroller.current;
    if (!node) return;
    setLeft(node.scrollLeft > 1);
    setRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
  }
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [servers.length]);
  return <section className="hostingSection hostingOwners">
    <header><Heading variant="heading-lg/semibold">{t("BOWmmT")}</Heading>
      <Button variant="overlay-secondary" size="small" onClick={() => openSettings("subscriptions", { scrollToGameServers: true })}>{t("z5YcJ+")}</Button>
      <Button variant="overlay-secondary" size="small" icon={ArrowLargeLeftIcon} aria-label={t("13/7kX")} disabled={!left}
        onClick={() => scroller.current?.scrollBy({ left: -408, behavior: "smooth" })} />
      <Button variant="overlay-secondary" size="small" icon={ArrowLargeRightIcon} aria-label={t("PDTjLN")} disabled={!right}
        onClick={() => scroller.current?.scrollBy({ left: 408, behavior: "smooth" })} />
    </header>
    {subscriptions.failed && <div role="alert">{t("5mlOCW")} <TextButton onClick={subscriptions.retry}>{t("w3ND8L")}</TextButton></div>}
    <div ref={scroller} onScroll={measure} className="hostingCarousel" data-left={left} data-right={right}>
      {servers.toReversed().map((server) => <OwnedCard key={server.id} server={server} open={open} highlight={highlight === server.id}
        subscription={server.subscription_id ? subscriptions.data?.get(server.subscription_id) : undefined}
        game={games?.find((g) => g.gameId === server.game_id && g.plans.some((p) => p.id === server.sku_id))} />)}
    </div>
  </section>;
}
