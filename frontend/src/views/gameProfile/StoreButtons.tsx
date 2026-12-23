import { Browser } from "@wailsio/runtime";
import { Button, Modal } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { storeLinks, type StoreLink } from "./storeLinks";

export function openGameLink(url: string) {
  void Browser.OpenURL(url).catch((error: unknown) => showToast(String(error), { kind: "error" }));
}

function StoreButton({ link }: { link: StoreLink }) {
  return <Button variant="secondary" fullWidth icon={link.icon} role="link" aria-label={t(link.action)} onClick={() => openGameLink(link.url)}>
    {t(link.label)}
  </Button>;
}

function chooseStore(game: GameRecord, links: StoreLink[]) {
  openModal((close) => <Modal size="small" title={t("/4gj6r")} subtitle={t("0acM2Y", { gameName: game.name })} onClose={close}>
    <div className="gameProfileStores">{links.map((link) => <StoreButton key={link.url} link={link} />)}</div>
  </Modal>);
}

export function StoreButtons({ game }: { game: GameRecord }) {
  const links = storeLinks(game);
  if (!links.length) return null;
  if (links.length <= 2) return <div className="gameProfileStores">{links.map((link) => <StoreButton key={link.url} link={link} />)}</div>;
  return <div className="gameProfileStores">
    {links[0].label === "QpN/Iz" && <StoreButton link={links[0]} />}
    <Button variant="secondary" fullWidth role="link" aria-label={t("nK60cc")} onClick={() => chooseStore(game, links)}>{t("/hMurx")}</Button>
  </div>;
}
