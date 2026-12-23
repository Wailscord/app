import { useEffect, useState, type ReactNode } from "react";
import { Button, Heading, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { ArrowSmallLeftIcon, XSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useRoute } from "@/router";
import { isJoinedGuild, isLurkingGuild, useGuild, useGuildStore } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { showJoinFailure } from "@/views/guilds/joinFailure";
import { clearGameCommunityPendingReturn, useGameCommunityStore } from "@/stores/gameCommunities";
import { useLurkingStore } from "@/stores/lurking";
import { joinPreviewedGuild, stopLurkingGuild, stopOtherLurkingGuilds } from "@/stores/actions/lurking";
import { openGameProfile } from "@/views/gameProfile/open";
import "./communities.css";

export function GameCommunityLurkerHost({ children }: { children: ReactNode }) {
  const route = useRoute();
  const generation = useLurkingStore((state) => state.generation);
  useGuildStore((state) => state.v);
  const pending = useGameCommunityStore((state) => state.pendingReturn);
  const guildId = route.name === "channel" ? route.guildId : null;
  const channelId = route.name === "channel" ? route.channelId : null;
  const lurking = isLurkingGuild(guildId);
  const busy = useLurkingStore((state) => guildId != null && (state.pending.has(guildId) || state.leaving.has(guildId)));
  const [error, setError] = useState(""), [welcome, setWelcome] = useState<string>();
  const joined = useGuild(welcome === guildId ? guildId : null);
  useEffect(() => {
    setError("");
    void stopOtherLurkingGuilds().catch((error: unknown) => {
      if (generation === useLurkingStore.getState().generation && !(error instanceof DOMException && error.name === "AbortError")) showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
    });
  }, [route, generation]);
  useEffect(() => {
    if (!pending || pending.channelId !== channelId) return;
    return () => {
      if (useGameCommunityStore.getState().pendingReturn === pending) clearGameCommunityPendingReturn(pending.gameId);
    };
  }, [pending, channelId]);
  async function act(action: "join" | "leave") {
    if (!guildId || busy) return;
    setError("");
    try {
      if (action === "join") {
        await joinPreviewedGuild(guildId);
        if (generation === useLurkingStore.getState().generation && isJoinedGuild(guildId)) setWelcome(guildId);
      }
      else await stopLurkingGuild(guildId);
    } catch (error) {
      if (showJoinFailure(error)) return;
      if (generation === useLurkingStore.getState().generation && !(error instanceof DOMException && error.name === "AbortError")) setError(error instanceof Error ? error.message : t("+XstB0"));
    }
  }
  const returning = pending?.channelId === channelId ? pending : null;
  return <div className="game-community-preview-host">
    {lurking && <div className="game-community-preview-notice" role="status">
      <Text>{t("AogJRO")}</Text>
      <Button size="small" submitting={busy} disabled={busy} onClick={() => void act("join")}>{t("RLch70")}</Button>
      <Button variant="icon-only" size="small" icon={XSmallIcon} disabled={busy} aria-label={t("cpT0Cq")} onClick={() => void act("leave")} />
    </div>}
    <div className="game-community-preview-content">{children}</div>
    {joined && <div className="game-community-welcome" role="dialog" aria-label={t("THgVCC", { guild: joined.name })}>
      <img alt="" width={64} height={64} src={assetURL("f527baf3eeb3d2cb.svg")} />
      <div>
        <Heading variant="heading-sm/semibold">{t("THgVCC", { guild: joined.name })}</Heading>
        <Text variant="body-sm/normal">{t("1yq3nO")}</Text>
        <Button autoFocus onClick={() => setWelcome(undefined)}>{t("hLw0wc")}</Button>
      </div>
    </div>}
    {returning && <div className="game-community-return" role="status">
      <Text>{tx("qxH/YE", { gameName: returning.gameName })}</Text>
      <Button icon={ArrowSmallLeftIcon} size="small" onClick={() => {
        if (generation !== useLurkingStore.getState().generation || useGameCommunityStore.getState().pendingReturn !== returning) return;
        clearGameCommunityPendingReturn(returning.gameId);
        openGameProfile(returning.gameId, { initialTab: returning.tab });
      }}>{t("DjifDP")}</Button>
    </div>}
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </div>;
}
