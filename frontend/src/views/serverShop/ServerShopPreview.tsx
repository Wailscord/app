import { useState } from "react";
import { Anchor, Button, Heading, NewBadge, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ArrowSmallRightIcon, CircleInformationIcon, CircleXIcon, EyeSlashIcon, GiftIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, dismissDiscoveryContent } from "@/stores/discovery";
import { gifAutoPlay, useCurrentUser, useMember, useMemberColor, useUserSetting } from "@/stores";
import { displayName, guildIconURL } from "@/utils";
import { openGuildSettings } from "@/views/guilds/settings";
import { billingMoney } from "../billing/data";

export type PreviewKind = "tab" | "page";
const asset = (name: string) => proxied(`https://cdn.discordapp.com/assets/server_products/storefront/${name}`);
const seenKey = "hasClickedGuildShopProductPreviewTab";
const ideas = [["73h51J", "gbjs/6"], ["mCoH0V", "l/BuSI"], ["psQktv", "nMhIZQ"], ["0ItLmF", "yQHqsC"]] as const;

const dismissPreview = () => void dismissDiscoveryContent(DiscoveryContent.SERVER_SHOP_PHANTOM_PREVIEW).catch(() => undefined);

function QuestionMark() {
  const animate = useUserSetting(gifAutoPlay), reduced = useReducedMotion();
  return <img className="shopPreviewMark" alt="" src={asset(animate && !reduced ? "question-mark.gif" : "question-mark.png")} />;
}

export function ShopPreviewNotice({ kind, onRemove }: { kind: PreviewKind; onRemove: () => void }) {
  return <div className="shopPreviewNotice"><div><EyeSlashIcon size="xs" /><Text variant="body-sm/normal">{t(kind === "tab" ? "F4Z0nV" : "pzTFpM")}</Text></div>
    <Button size="small" variant="secondary" onClick={() => { dismissPreview(); onRemove(); }}>{t(kind === "tab" ? "YF35pV" : "r30bky")}</Button></div>;
}

export function ShopPreviewHero({ guild, account, kind }: { guild: Guild; account: string; kind: PreviewKind }) {
  const user = useCurrentUser(), member = useMember(guild.id, account), color = useMemberColor(guild.id, account);
  return <section className="serverShopHero">
    <img className="serverShopIcon" alt="" src={guildIconURL(guild, 64) ?? asset("default-guild-icon.png")} />
    <div><Heading level={2} variant="heading-xl/semibold" lineClamp={2}>{t("rtgp7q")}</Heading>
      <p>{tx("7JwrlH", { username: displayName(user, member), usernameHook: (children, key) => <span key={key} style={{ color: color?.color }}>{children}</span> })}</p>
      <p>{t(kind === "tab" ? "LvXy/H" : "XyqKh8")}</p></div>
    <img alt="" src={asset("default-header.png")} />
  </section>;
}

export function ShopPreviewTab({ selected, onSelect, onRemove }: { selected: boolean; onSelect: () => void; onRemove: () => void }) {
  const [fresh, setFresh] = useState(() => !readJSON(seenKey, false));
  return <div className="shopPreviewTab"><button className="wc-focus-ring" aria-pressed={selected} onClick={() => { writeJSON(seenKey, true); setFresh(false); onSelect(); }}>
    <span>{fresh ? <QuestionMark /> : <GiftIcon width={20} height={20} />}</span><div><strong>{t("odvTUp")} {fresh && <NewBadge />}</strong><small>{t("827i8I")}</small></div>
  </button>
    <Button variant="icon-only" size="tiny" icon={CircleXIcon} aria-label={t("WAI6xu")} onClick={() => { dismissPreview(); onRemove(); }} /></div>;
}

export function ShopPreviewContent({ guild }: { guild: Guild }) {
  return <div className="shopPreview">
    <div>
      <article className="serverProduct" inert><div className="serverProductPreview"><img alt="" src={asset("preview-thumbnail.png")} /><strong>{t("U2hvDo")}</strong><span>{t("w/TNGT")}</span></div>
        <footer><div>{billingMoney(0, "usd")}<small>{t("ih4QMU")}</small></div></footer><QuestionMark /></article>
      <section className="shopPreviewIdeas">
        <div><div className="shopPreviewPills">{ideas.map((row) => <div key={row[0]}>{row.map((key) => <Text tag="span" key={key} variant="body-sm/normal">{t(key)}</Text>)}</div>)}</div>
          <div className="shopPreviewStart"><Text variant="body-lg/medium" color="text-strong">{t("67arYL")}</Text>
            <Button icon={ArrowSmallRightIcon} iconPosition="end" onClick={() => openGuildSettings(guild.id, "products")}>{t("oyzLpD")}</Button></div></div>
        <img alt="" src={asset("preview-mural.png")} />
      </section>
    </div>
    <div className="shopPreviewHelp"><CircleInformationIcon size="xs" /><Text variant="body-sm/normal" color="text-muted">
      {tx("umfZ8q", { learnMoreLink: "https://discord.com/servershop", $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text></div>
  </div>;
}
