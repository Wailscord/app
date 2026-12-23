import { useEffect, useState, type RefObject } from "react";
import { Button, DiscoveryCoachmark, NewBadge, Text, Tooltip } from "@/components/common";
import { canonicalGameId, type ApplicationRecord } from "@/discord/games";
import { CloudIcon } from "@/icons";
import { t } from "@/i18n";
import { AppService, NativeEvents, proxied } from "@/platform/native";
import { cloudPlayApplication, cloudPlayTarget, type CloudPlaySource } from "@/stores/cloudPlay";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { useActivityPlay, usePublicActivity } from "@/views/discoverApps/actions";

export function useNativeGameTarget(kind: "launch" | "join", id: string | undefined, alternate?: string) {
  const owner = useUserStore((s) => s.authSession);
  const account = useEmbeddedActivitiesStore((s) => s.accountId);
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const epoch = useEmbeddedActivitiesStore((s) => s.epoch);
  const [result, setResult] = useState<{ id: string; alternate?: string; kind: string; epoch: number; owner: object; local: string | null }>();
  useEffect(() => {
    if (!id || !owner || !account || !session) return;
    const ids = kind === "join" ? null : alternate && alternate !== id ? [id, alternate] : [id];
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      setResult(undefined);
      const request = ids ? AppService.launchableGame(account, session, ids) : AppService.gameJoinDestination(account, session, id);
      void request.then((local) => {
        if (generation === current && (!ids || local === null || ids.includes(local))) setResult({ id, alternate, kind, epoch, owner, local });
      }).catch(() => undefined);
    };
    refresh();
    const off = NativeEvents.onGameApplications(refresh);
    window.addEventListener("focus", refresh);
    return () => { generation++; off(); window.removeEventListener("focus", refresh); };
  }, [id, alternate, kind, epoch, owner, account, session]);
  if (result && result.id === id && result.alternate === alternate && result.kind === kind && result.epoch === epoch && result.owner === owner) return result.local;
}

export function useLocalGameTarget(source: CloudPlaySource | undefined, record?: ApplicationRecord) {
  const id = typeof source === "string" ? source : source?.id;
  const alternate = typeof source === "string" ? record?.linked_games?.find((link) => link.type === 2)?.id ?? (record && canonicalGameId(record))
    : source?.linked_applications?.find((link) => link.type === 2)?.id;
  return useNativeGameTarget("launch", id, snowflake(alternate) ? alternate : undefined);
}

type Surface = "game" | "modal" | "popout" | "invite";

export function useGameOffer(source: CloudPlaySource, surface: Surface, onClose?: () => void, allowLocal = false) {
  const record = usePublicActivity(typeof source === "string" ? source : undefined);
  useCurrentUser();
  useUserStore((s) => s.countryCode);
  usePublicActivity(cloudPlayTarget(source));
  const app = cloudPlayApplication(source);
  const local = useLocalGameTarget(app || allowLocal ? source : undefined, record);
  const play = useActivityPlay(local === null ? app : undefined, () => {
    if (surface !== "game") {
      void dismissDiscoveryContent(DiscoveryContent.CLOUD_PLAY_NEW_BADGE).catch(() => undefined);
      void dismissDiscoveryContent(DiscoveryContent.CLOUD_PLAY_POPOVER).catch(() => undefined);
    }
    onClose?.();
  }, { from: "cloud", source });
  return { play, local };
}

export function CloudPlay({ source, surface, onClose }: {
  source: CloudPlaySource; surface: Exclude<Surface, "invite">; onClose?: () => void;
}) {
  const { play } = useGameOffer(source, surface, onClose);
  return <CloudPlayButton play={play} surface={surface} />;
}

const playTip = "https://cdn.discordapp.com/assets/content/5915cd247ac6483ec4affbfd6004c9f0379475a4de474e3d2021fc013022a823.svg";

export function CloudPlayTip({ source, target }: { source: CloudPlaySource; target: RefObject<HTMLElement | null> }) {
  const { play } = useGameOffer(source, "popout");
  const badge = !useDiscoveryContentDismissed(DiscoveryContent.CLOUD_PLAY_NEW_BADGE);
  const shown = useDiscoveryContent(DiscoveryContent.CLOUD_PLAY_POPOVER, !!play && badge);
  const dismiss = () => void dismissDiscoveryContent(DiscoveryContent.CLOUD_PLAY_POPOVER).catch(() => undefined);
  return <DiscoveryCoachmark shown={shown} target={target} position="left" gradient="pink" title={t("+WNDtV")} body={t("5QKxGI")} onClose={dismiss}
    graphic={<img src={proxied(playTip)} alt="" />} actions={<Button fullWidth icon={CloudIcon} onClick={() => play?.start()}>{t("jaYS/h")}</Button>} />;
}

export function CloudPlayRow({ source, name }: { source: CloudPlaySource; name: string }) {
  const { play } = useGameOffer(source, "popout");
  const badge = useDiscoveryContent(DiscoveryContent.CLOUD_PLAY_NEW_BADGE, !!play);
  if (!play) return null;
  return <><div className="up-cloudPlayDivider" /><div className="up-cloudPlay">
    <div>{badge && <NewBadge />}<Text variant="body-xs/medium">{t("RmiYF3", { gameName: name })}</Text></div>
    <Tooltip text={t("JVwWva")}><Button size="small" icon={CloudIcon} onClick={(event) => { event.stopPropagation(); play.start(); }}>{t("YsIsPU")}</Button></Tooltip>
  </div></>;
}

export function CloudPlayButton({ play, surface }: {
  play: ReturnType<typeof useGameOffer>["play"]; surface: Exclude<Surface, "invite">;
}) {
  const badge = useDiscoveryContent(DiscoveryContent.CLOUD_PLAY_NEW_BADGE, surface === "modal" && !!play);
  if (!play) return null;
  const button = <Tooltip text={t("JVwWva")}><Button variant={surface === "game" ? "overlay-secondary" : "brand"}
    size={surface === "game" ? "medium" : "small"} fullWidth={surface !== "modal"} icon={CloudIcon} onClick={(event) => {
      event.stopPropagation();
      play.start();
    }}>{t("jaYS/h")}</Button></Tooltip>;
  if (surface === "game") return <div className="gameProfileCloudPlay">{button}</div>;
  if (surface === "popout") return button;
  return <><div className="up-cloudPlayDivider" /><div className="up-cloudPlay">
    <div>{badge && <NewBadge />}<Text variant="body-xs/medium">{t("IQjdmV")}</Text></div>{button}
  </div></>;
}
