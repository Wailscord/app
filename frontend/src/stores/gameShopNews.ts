import { useEffect } from "react";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { defineStore } from "./core";
import { on } from "./dispatcher";

export interface GameShopNews {
  id: string;
  type: "guild-discord-announcement" | "guild-application-announcement";
  application_id: string;
  application_name: string;
  asset_id?: string | null;
  background_image_asset_id?: string | null;
  asset_fully_qualified_url?: string | null;
  video_asset_fully_qualified_url?: string | null;
  popover_title?: string;
  popover_body?: string;
  popover_cta?: string | null;
}

const useNews = defineStore(() => ({ v: 0, news: new Map<string, GameShopNews | null>() }));
on(["READY", "LOGOUT"], () => useNews.setState({ news: new Map() }));

function save(guildId: string, value: GameShopNews | null) {
  useNews.setState(({ news }) => ({ news: new Map(news).set(guildId, value) }));
}

export function useGameShopNews(guildId: string) {
  const entry = useNews((state) => state.news.get(guildId));
  useEffect(() => {
    if (useNews.getState().news.has(guildId)) return;
    save(guildId, null);
    void api<GameShopNews>("GET", `/partner-sdk/guilds/${guildId}/application-storefront/announcement`).then((news) => {
      if (snowflake(news?.id) && snowflake(news.application_id) && useNews.getState().news.has(guildId)) save(guildId, news);
    }, () => undefined);
  }, [guildId]);
  return entry ?? undefined;
}
