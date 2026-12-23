import { Button, Spinner } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ShopIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { renderEmbeds, useCan, useCurrentUser, useMember, useUserSetting } from "@/stores";
import { Permissions } from "@/utils";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { ProductCard, ShopCover } from "@/views/serverShop";
import type { GuildProduct, ShopSummary } from "@/views/serverShop/data";
import { useShopPreview } from "@/views/serverShop/embeds";
import type { ServerShopLink } from "../message/markup";
import { ObscuredMedia } from "./attachments";
import "./serverShopEmbeds.css";

function ShopCard({ guild, data }: { guild: Guild; data: ShopSummary }) {
  return <article className="serverShopEmbed">
    <ShopCover settings={data.settings} />
    <div><ShopIcon width={16} height={16} />{t("al5EXL")}</div>
    <h3>{t("NZeik9", { guildName: guild.name })}</h3>
    {data.settings.description && <p>{data.settings.description}</p>}
    <footer>
      <span aria-hidden>{guild.icon ? <img src={guildIconURL(guild, 96)} alt="" /> : guildAcronym(guild.name)}</span>
      <ul><li>{t("tKZNlb", { listingCount: data.count })}</li>
        {data.since != null && <li>{t("kXr8+b", { createdYear: data.since })}</li>}</ul>
      <Button icon={ShopIcon} onClick={() => navigate(channelPath(guild.id, "shop"))}>{t("jXx1CC")}</Button>
    </footer>
  </article>;
}

function Product({ guild, product }: { guild: Guild; product: GuildProduct }) {
  const account = useCurrentUser();
  const member = useMember(guild.id, account?.id);
  const admin = useCan(Permissions.ADMINISTRATOR, guild);
  return <ProductCard guild={guild} product={product} disabled={admin || !!member?.pending} />;
}

function Preview({ guildId, productId }: ServerShopLink) {
  const result = useShopPreview(guildId, productId);
  if (!result || result.data === null) return null;
  const { guild, data } = result;
  if (!data) return productId ? null : <div className="serverShopEmbed"><Spinner aria-label={t("pfChQr")} /></div>;
  return "id" in data ? <Product guild={guild} product={data} /> : <ShopCard guild={guild} data={data} />;
}

interface Props { links: ServerShopLink[]; channel: Channel; spoiler: boolean; edited: string | null }
export function ServerShopEmbeds({ links, channel, spoiler, edited }: Props) {
  if (!useUserSetting(renderEmbeds)) return null;
  return links.map(({ guildId, productId }) => {
    if (productId && guildId !== channel.guild_id) return null;
    const key = `${guildId}:${productId ?? ""}`;
    return spoiler ? <ObscuredMedia key={`${key}:${edited}`} spoiler><Preview guildId={guildId} productId={productId} /></ObscuredMedia> :
      <Preview key={key} guildId={guildId} productId={productId} />;
  });
}
