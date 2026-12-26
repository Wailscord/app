import { useEffect, type ReactNode } from "react";
import { Button, Heading, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { ArrowSmallLeftIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useRoute } from "@/router";
import { useGuild } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { clearGameCommunityPendingReturn, useGameCommunityStore } from "@/stores/gameCommunities";
import { useLurkingStore } from "@/stores/lurking";
import { stopLeftPreviews } from "@/stores/actions/lurking";
import { openGameProfile } from "@/views/gameProfile/open";
import "./communities.css";

export function GameCommunityLurkerHost({ children }: { children: ReactNode }) {
  const route = useRoute();
  const generation = useLurkingStore((state) => state.generation);
  const pending = useGameCommunityStore((state) => state.pendingReturn);
  const guildId = route.name === "channel" ? route.guildId : null;
  const channelId = route.name === "channel" ? route.channelId : null;
  const welcome = useLurkingStore((state) => state.welcome);
  const joined = useGuild(welcome === guildId ? guildId : null);
  useEffect(() => {
    void stopLeftPreviews().catch((error: unknown) => {
      if (generation === useLurkingStore.getState().generation && !(error instanceof DOMException && error.name === "AbortError")) showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
    });
  }, [route, generation]);
  useEffect(() => {
    if (!pending || pending.channelId !== channelId) return;
    return () => {
      if (useGameCommunityStore.getState().pendingReturn === pending) clearGameCommunityPendingReturn(pending.gameId);
    };
  }, [pending, channelId]);
  const returning = pending?.channelId === channelId ? pending : null;
  return <div className="game-community-preview-host">
    <div className="game-community-preview-content">{children}</div>
    {joined && <div className="game-community-welcome" role="dialog" aria-label={t("THgVCC", { guild: joined.name })}>
      <img alt="" width={64} height={64} src={assetURL("f527baf3eeb3d2cb.svg")} />
      <div>
        <Heading variant="heading-sm/semibold">{t("THgVCC", { guild: joined.name })}</Heading>
        <Text variant="body-sm/normal">{t("1yq3nO")}</Text>
        <Button autoFocus onClick={() => useLurkingStore.setState({ welcome: undefined })}>{t("hLw0wc")}</Button>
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
  </div>;
}
