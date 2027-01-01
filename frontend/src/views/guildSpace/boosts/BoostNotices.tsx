import type { ReactNode } from "react";
import { Button, Clickable, Modal, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { BoostGemIcon, CircleErrorIcon, PlayIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { guildSpaceEntry } from "@/stores/guildSpace";
import { useCurrentUser } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { boostBalance, boostSKUs } from "./model";
import { BoostPurchase } from "./Checkout";
import { refreshBoostContext } from "./actions";
import "./boostNotices.css";

const film = "https://cdn.discordapp.com/assets/content/f0b9a61f96ee69dc341c22c04fe6458660d9317caae3d381c05cf8348fca5b95.mp4";
const poster = "https://cdn.discordapp.com/assets/content/7b8d6c9c9f8bc8092089a2f55081695d40f7f303f053fcc6f944bf4b38403573.png";

function BoostFilm({ guild, onClose }: { guild: Guild; onClose(): void }) {
  const account = useCurrentUser()?.id;
  function boost() {
    if (!account) return;
    onClose();
    openModal((close) => <BoostPurchase guildId={guild.id} account={account} required={1} onClose={close}
      onComplete={async () => { await refreshBoostContext(guild.id, account); close(); }} />);
  }
  return <Modal title={t("0f1VCH")} size="xxl" onClose={onClose} footer={<Button variant="expressive" icon={BoostGemIcon} onClick={boost}>{t("gKmQ1G")}</Button>}>
    <video className="boostFilm" src={proxied(film)} poster={proxied(poster)} controls autoPlay playsInline />
  </Modal>;
}

function FilmCard({ guild, onDismiss }: { guild: Guild; onDismiss?(): void }) {
  const picture = <Clickable className="boostFilmPreview" aria-label={t("103aY+")} onClick={() => openModal((close) => <BoostFilm guild={guild} onClose={close} />)}>
    <img src={proxied(poster)} alt="" /><span><PlayIcon size="md" aria-hidden /></span>
    {!onDismiss && <Text tag="span" variant="body-sm/semibold" color="none" className="boostFilmTitle">{t("diMhWc")}</Text>}
  </Clickable>;
  if (!onDismiss) return <div className="boostFilmCard">{picture}</div>;
  return <div className="boostFilmCard">
    <Button className="boostFilmClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={onDismiss} />
    {picture}
    <div><Text variant="body-md/semibold" color="text-strong">{t("diMhWc")}</Text><Text variant="body-sm/normal">{t("pycxTr")}</Text></div>
  </div>;
}

function LosingPerks({ guild }: { guild: Guild }) {
  const { powerups, powerupEntitlements: entitlements } = guildSpaceEntry(guild.id);
  const ending = entitlements.filter((entry) => entry.ends_at != null && powerups.has(entry.sku_id));
  const { spent, total } = boostBalance(guild, entitlements), missing = spent - total;
  if (!ending.length || missing <= 0) return null;
  const names = ending.map((entry) => powerups.get(entry.sku_id)?.title).join(", ");
  return <div className="boostLosing">
    <CircleErrorIcon size="md" color="var(--text-feedback-warning)" aria-hidden />
    <Text variant="body-md/semibold" color="text-feedback-warning">{t("n5hQhc")}</Text>
    <Text variant="body-sm/normal">{t("iAaAiG", { boostCount: missing, perksString: names })}</Text>
    {ending.some((entry) => entry.sku_id === boostSKUs.vanity) && <Text variant="body-sm/normal" color="text-feedback-warning">{t("Sfr0Jw")}</Text>}
  </div>;
}

export function BoostNotices({ guild, admin }: { guild: Guild; admin: boolean }) {
  const shown = useDiscoveryContent(DiscoveryContent.GUILD_POWERUPS_OVERVIEW_SIDEBAR_VIDEO_CARD, admin);
  if (!admin) return <FilmCard guild={guild} />;
  const notices: ReactNode[] = [];
  if (guild.features.includes("PREMIUM_TIER_3_OVERRIDE")) notices.push(<Text key="levels" variant="body-sm/normal" className="boostLevelsNotice">{t("l9n4QZ")}</Text>);
  notices.push(<LosingPerks key="losing" guild={guild} />);
  if (shown) notices.push(<FilmCard key="film" guild={guild} onDismiss={() => { void dismissDiscoveryContent(DiscoveryContent.GUILD_POWERUPS_OVERVIEW_SIDEBAR_VIDEO_CARD).catch(() => undefined); }} />);
  return <section className="boostNotices"><Text variant="heading-sm/semibold" color="text-strong" className="boostNoticesTitle">{t("3FRirU")}</Text>{notices}</section>;
}
