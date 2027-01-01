import type { ComponentType, ReactNode } from "react";
import { Anchor, Text, Tooltip } from "@/components/common";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import type { GameRecord } from "@/discord/games";
import { MobilePhoneIcon, NintendoSwitchNeutralIcon, PlaystationNeutralIcon, RobloxNeutralIcon, ScreenIcon, XboxNeutralIcon, type IconProps } from "@/icons";
import { SectionTitle } from "./ProfileShelf";
import { gameLinks, type GameLink } from "./storeLinks";

const GENRES: readonly MessageKey[] = [
  "9b4eUr", "1o2/IM", "e9Yo4H", "WCkEjT", "xQ4VmK", "WA3189", "6UPFdw", "SVPCt9", "15p8on", "AxkUBp", "Iwr38m", "2HRHJO", "/IwK3s", "2+Vu4Q", "CCzRiK", "FE7rnk", "Erzgca", "YQHhog", "5CNg1o", "c4NuO/", "yayVgs", "qicemc", "zWzaCv", "+pk6sd", "TDS96y", "wltDUE", "olTaq4", "SN+NS3", "sxMPdm", "Q7msr+", "ZtECf3", "byt5Fo", "BKwiwY", "O0B7XM", "jPYb/z", "o+D1Bm", "PJ5o4E", "82afJw", "DQvfei", "slOYkj", "aeQPlG", "g7oe5X", "yBDEP0", "GVaAci", "KPznxl", "hJ62Q/", "PSh0CV", "3y9hAT", "KovTD8", "19h4dX", "sBqLsP", "yS4ddj", "SULyIO", "VDsbru", "YDCIrO", "i1m1t8", "KepcSI", "rm7Ggs", "kX85vy", "klIi67", "GOaaFb", "X8/Ee9", "qPgrgw", "diBclF", "1+ottx", "aLlxjC", "LRPgbt", "hz9Xvj", "Sbxowr", "vcerEn",
];
const PLATFORMS: { ids: number[]; label: MessageKey; icon: ComponentType<IconProps> }[] = [
  { ids: [0, 6, 7], label: "KT6uCJ", icon: ScreenIcon }, { ids: [3, 4], label: "0DvssQ", icon: MobilePhoneIcon },
  { ids: [1], label: "DDWUJp", icon: XboxNeutralIcon }, { ids: [2], label: "fzMz2s", icon: PlaystationNeutralIcon },
  { ids: [5], label: "AMW8je", icon: NintendoSwitchNeutralIcon }, { ids: [8], label: "MPURhG", icon: RobloxNeutralIcon },
];
export function gameGenreLabel(genre: number) {
  return t(GENRES[genre] ?? "9b4eUr");
}
export function gameGenreLabels(game: GameRecord): string {
  return game.genres?.map(gameGenreLabel).join(", ") ?? "";
}
const gameIdentity = "https://discord.com/developers/applications/select/game-identity";

function GameLinks({ links }: { links: GameLink[] }) {
  return <span className="gameProfileLinks">{links.map(({ url, label, icon: Icon }) => <Tooltip key={url} text={t(label)} labelChild={false}>
    <Anchor href={url} aria-label={t(label)}><Icon size="xs" color="currentColor" /></Anchor>
  </Tooltip>)}</span>;
}

export function GameMetadata({ game }: { game: GameRecord }) {
  const developers = game.companies?.filter((company) => company.roles.includes(2)) ?? [];
  const publishers = game.companies?.filter((company) => company.roles.includes(1)) ?? [];
  const platforms = PLATFORMS.filter(({ ids }) => ids.some((id) => game.platforms?.includes(id)));
  const links = gameLinks(game);
  const release = game.first_release_date == null ? undefined : new Date(game.first_release_date);
  const rows: { label: MessageKey; value?: ReactNode }[] = [
    { label: game.genres?.length === 1 ? "mjFKqn" : "pDgwYB", value: gameGenreLabels(game) },
    { label: publishers.length === 1 ? "4Byy/G" : "Hc7Enk", value: publishers.map((company) => company.name).join(", ") },
    { label: developers.length === 1 ? "na3PT0" : "KATEJB", value: developers.map((company) => company.name).join(", ") },
    { label: "H3mPDT", value: release && Number.isFinite(release.getTime()) ? release.toLocaleDateString(getLocale(), { dateStyle: "long" }) : undefined },
    { label: platforms.length > 1 ? "PNqxNe" : "UxAag+", value: platforms.length > 0 && platforms.map(({ label, icon: Icon }) => <Tooltip key={label} text={t(label)} labelChild={false}>
      <span role="img" aria-label={t(label)}><Icon size="xs" color="currentColor" /></span>
    </Tooltip>) },
    { label: "Oj3o1/", value: links.length > 0 && <GameLinks links={links} /> },
    { label: "BwQ+9e", value: tx("XPFZVl", {
      igdbLink: "https://www.igdb.com/about", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor>,
    }) },
  ];
  const claimed = game.linked_applications?.some((link) => link.type === 2);
  return <section className="gameProfileSection" aria-label={t("7OjmmH")}>
    <SectionTitle>{t("7OjmmH")}</SectionTitle>
    <dl className="gameProfileMetadata">{rows.map((row) => <div key={row.label}>
      <Text tag="dt" color="text-subtle" variant="body-sm/normal">{t(row.label)}</Text>
      <Text tag="dd" color="text-subtle" variant="body-sm/normal">{row.value || t("GruYxV")}</Text>
    </div>)}</dl>
    {!claimed && <Text variant="body-xs/normal" color="text-muted" className="gameProfileClaim">{tx("KAjfKl", {
      claimLink: (children, key) => <Anchor key={key} href={gameIdentity}>{children}</Anchor>,
    })}</Text>}
  </section>;
}
