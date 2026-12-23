import { useRef, useState } from "react";
import { Button, Clickable, DiscoveryCoachmark, NewBadge } from "@/components/common";
import { ShopIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryObject, isDiscoveryObjectDismissed } from "@/stores/discovery";
import { useGameShopNews, type GameShopNews } from "@/stores/gameShopNews";
import { useUserSettingsStore } from "@/stores/userSettings";
import { storeAssetURL } from "@/utils/cdn";
import { discordMediaURL } from "@/utils/externalURL";
import { showStatusError } from "./AccountStatus";
import "./gameShopRow.css";

const badge = DiscoveryContent.GAME_SHOP_NEW_BADGE, popover = DiscoveryContent.GAME_SHOP_NEW_DROP_POPOVER;

function newsContent(news: GameShopNews) {
  if (news.type === "guild-discord-announcement") {
    const image = proxied(discordMediaURL(news.asset_fully_qualified_url ?? undefined));
    const video = proxied(discordMediaURL(news.video_asset_fully_qualified_url ?? undefined));
    const graphic = video ? <video src={video} poster={image} autoPlay muted loop playsInline /> : image && <img src={image} alt="" />;
    return graphic && news.popover_title ? { title: news.popover_title, body: news.popover_body, action: news.popover_cta, graphic } : undefined;
  }
  const image = storeAssetURL(news.application_id, news.asset_id, 256);
  if (!image) return;
  const background = storeAssetURL(news.application_id, news.background_image_asset_id, 256);
  return { title: t("7PvvS9"), body: t("9J4h1a", { applicationName: news.application_name }), action: undefined,
    graphic: <div className="gameShopDrop" style={background ? { backgroundImage: `url("${background}")` } : undefined}><img src={image} alt={t("ulQB+t")} /></div> };
}

export function GameShopRow({ guildId }: { guildId: string }) {
  const row = useRef<HTMLDivElement>(null);
  const news = useGameShopNews(guildId);
  useUserSettingsStore((state) => state.v);
  const [closed, setClosed] = useState<string>();
  const content = news && newsContent(news);
  const dismiss = (...ids: (typeof badge | typeof popover)[]) => {
    if (!news) return;
    setClosed(news.id);
    void Promise.all(ids.map((id) => dismissDiscoveryObject(id, news.id))).catch(showStatusError);
  };
  function open() {
    dismiss(badge, popover);
    navigate(`/shop?tab=game-shops&guildId=${guildId}`);
  }
  return <li className="vc_containerDefault guilds-action">
    <div ref={row} className="ch_wrapper">
      <Clickable className="ch_link" role="treeitem" aria-selected={false} onClick={open}>
        <div className="ch_linkTop"><ShopIcon size="md" className="ch_icon" /><div className="ch_name">{t("vyaWs7")}</div>
          {news && !isDiscoveryObjectDismissed(badge, news.id) && <NewBadge />}</div>
      </Clickable>
    </div>
    {news && content && <DiscoveryCoachmark shown={closed !== news.id && !isDiscoveryObjectDismissed(popover, news.id)} target={row} gradient="purple" graphicSize="lg"
      title={content.title} body={content.body} graphic={content.graphic} onClose={() => dismiss(popover)}
      actions={<Button onClick={open}>{content.action || t("RzWDqY")}</Button>} />}
  </li>;
}
