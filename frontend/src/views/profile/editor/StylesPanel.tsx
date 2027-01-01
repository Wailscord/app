import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Anchor, Avatar, Button, NewBadge, Select, Text, TextBadge, Tooltip, cx } from "@/components/common";
import { t, tx } from "@/i18n";
import { ArrowSmallLeftIcon, DiceIcon, DoubleChevronSmallRightIcon, EyeIcon, LockIcon, NitroWheelIcon, PaintbrushThinIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { refreshed } from "@/stores/copyRefresh";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { itemImage } from "@/stores/actions/shop";
import { useCollectiblePreview } from "@/stores/collectiblePreviews";
import { useGuilds } from "@/stores/guild";
import { getMember, useMemberStore } from "@/stores/member";
import { useSelectedGuildId } from "@/stores/selected";
import { useCurrentUser } from "@/stores/user";
import { guildIconURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { nitroSKU, offerEnds, trialFree, useNitroOffer } from "@/views/nitroSubscription/offers";
import { ColorPicker } from "@/views/settings/ProfileColorSettings";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { StyledName } from "../StyledName";
import { StyleGroup, StyleTile, ThemeTile, type Clear } from "./StyleTile";
import type { MyProfile } from "./useMyProfile";
import { imageValue, inherited, nameStyleValue, useCollectible, wearValue } from "./values";

const PANEL = "user-profile-editing-panel";
const NOTICE = "per-server-profile-editing-notice-dismissed";

function ProfileSelect({ own }: { own: MyProfile }) {
  const guilds = useGuilds();
  const recent = useSelectedGuildId();
  const [origin] = useState(own.guild?.id ?? recent);
  useMemberStore((s) => s.v);
  const options = useMemo(() => {
    const row = (icon: ReactNode, name: string, nick?: string | null) => <span className="pe-profileOption">{icon}<span>
      <Text variant="body-md/normal" color="currentColor" lineClamp={1}>{name}</Text>{nick && <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{nick}</Text>}
    </span></span>;
    const servers = guilds.toSorted((a, b) => Number(b.id === origin) - Number(a.id === origin)).map((guild) => {
      const src = guildIconURL(guild, 32);
      return { value: guild.id, label: row(src ? <img alt="" src={src} width={20} height={20} /> : null, guild.name, getMember(guild.id, own.user.id)?.nick) };
    });
    return [{ value: "main", label: row(null, t(refreshed("2p07FR", "5cAdZ3"))) }, ...servers];
  }, [guilds, origin, own.user.id]);
  return <Select variant="text" aria-label={t("rki38K")} options={options} value={own.guild?.id ?? "main"} disabled={own.hidden || own.saving}
    onChange={(id) => own.select(id === "main" ? undefined : id)} />;
}

const originName = (draft: MyProfile["draft"]) => draft?.avatarOrigin?.archived?.description ?? draft?.avatarOrigin?.description;

function shortened(text?: string) {
  if (!text || text.length <= 25) return text;
  const space = text.lastIndexOf(" ", 25);
  return t("OIhEjF", { truncatedText: text.slice(0, space > 0 ? space : 25) });
}

function ImageTile({ own, field, disabled }: { own: MyProfile; field: "avatar" | "banner"; disabled: boolean }) {
  const { form, draft, guild, user } = own;
  const value = draft?.[field], saved = form.saved[field], main = guild && user[field];
  const unset = value === null || value === undefined && saved == null;
  const avatar = field === "avatar";
  const clear: Clear | undefined = unset ? undefined : { type: main ? "reset" : "remove", run: () => own.edit(avatar ? { avatar: null } : { banner: null }),
    label: t(avatar ? main ? "Y0mxy1" : "twB3fz" : main ? "jHlJNS" : "tT9n7D") };
  const src = avatar ? own.look.avatar : own.look.banner;
  return <StyleTile label={avatar ? t("lqaIxI") : t("yiRnNO")} action={t(avatar ? "4OynCD" : "W86r+Q")} value={imageValue(field, value, saved, avatar ? originName(draft) : draft?.bannerDescription)}
    hint={unset && main ? inherited(t(avatar ? "16GpW/" : "keN7ib")) : undefined} disabled={disabled} clear={clear} empty={unset && !main} overlay={!avatar} open={() => own.pick(field)}>
    {src ? <img alt="" src={src} className={avatar ? "pe-avatar" : "pe-fill"} /> : <div className="pe-fill" style={{ background: rgbHex(own.look.accent) }} />}
  </StyleTile>;
}

const skeletons = {
  light: "https://cdn.discordapp.com/assets/content/6ccc97f30d0e11f23e116bb2534831ca573533a9dd726f5859ae527e82cdf37a.png",
  dark: "https://cdn.discordapp.com/assets/content/82b9aaf680c9ca85c8e9cdb51056df7d33d865e18e645393934b76c03b944611.png",
};

const wear = {
  0: { label: "7v0T9P", action: "HykynS", remove: "2U4Bga", reset: "pJsnPf" },
  1: { label: "wR5wOo", action: "/6nv6N", remove: "uMuafO", reset: "SQy/Po" },
  2: { label: "x5CoXR", action: "BwdeM1", remove: "9zwziY", reset: "neYqhR" },
  3: { label: "GWrZOd", action: "oTSa/q", remove: "nQBruk", reset: "j6hZyM" },
} as const;

function WearTile({ own, kind, disabled }: { own: MyProfile; kind: 0 | 1 | 2 | 3; disabled: boolean }) {
  const { form, draft, guild } = own;
  const sku = form.wear.selected[kind], main = guild && form.main[kind];
  const equipped = useCollectible(kind, sku), fallback = useCollectible(kind, sku ? null : main);
  const copy = wear[kind];
  const [active, setActive] = useState(false);
  const sample = useCollectiblePreview(kind, !sku && !main && !disabled, active);
  const image = sample ? itemImage(sample, kind === 0) : (equipped ?? fallback)?.image;
  const sampled = sample && "pe-sample";
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  return <StyleTile label={t(copy.label)} action={t(copy.action)} shape={kind === 2 ? "bar" : "square"} disabled={disabled} empty={!sku && !main} open={() => own.pick(kind)} interact={setActive}
    value={sku ? wearValue(kind, draft?.wear?.[kind]?.name ?? equipped?.name, !!draft?.wear?.[kind]) : t("3Xph0/")}
    hint={!sku && main ? inherited(wearValue(kind, fallback?.name, false)) : undefined}
    clear={sku ? { type: main ? "reset" : "remove", label: t(main ? copy.reset : copy.remove), run: () => own.edit({ wear: { ...draft?.wear, [kind]: null } }) } : undefined}>
    {kind === 2 ? image && <img alt="" src={image} className={cx("pe-fill", sampled)} /> :
      kind === 0 ? <div className={cx("pe-decoration", sampled)} data-empty={!image || undefined}><Avatar size={72} src={own.look.avatar} decoration={image} aria-hidden /></div> :
      <div className={cx(kind === 1 ? "pe-effect" : "pe-frame", sampled)} data-empty={!image || undefined}><img alt="" src={proxied(light ? skeletons.light : skeletons.dark)} />{image && <img alt="" src={image} />}</div>}
  </StyleTile>;
}

function NameStyleTile({ own, disabled }: { own: MyProfile; disabled: boolean }) {
  const { form, guild, user, look } = own;
  const main = guild && user.display_name_styles;
  return <StyleTile label={t("vKBV4A")} action={t("lsjENp")} shape="bar" value={nameStyleValue(form.style)} hint={!form.style && main ? inherited(nameStyleValue(main)) : undefined}
    disabled={disabled} empty={!form.style && !main} open={() => own.pick("style")}
    clear={form.style ? { type: main ? "reset" : "remove", label: t(main ? "en3ogK" : "Wqmi/h"), run: () => own.edit({ displayNameStyles: null }) } : undefined}>
    <Text variant="heading-xl/semibold" lineClamp={1}><StyledName name={look.name} styles={look.styles} preview /></Text>
  </StyleTile>;
}

function BannerColorTile({ own, disabled }: { own: MyProfile; disabled: boolean }) {
  const { accent, palette } = own.form, color = accent ?? palette[0];
  return <StyleTile label={t("/X3fkf")} action={t("kRMJ1v")} shape="bar" value={rgbHex(color)} disabled={disabled} overlay
    popup={({ closePopout }) => <ColorPicker color={color} palette={palette} onChange={(accentColor) => own.edit({ accentColor })} close={closePopout} />}>
    <div className="pe-fill" style={{ background: rgbHex(color) }} />
  </StyleTile>;
}

function Styles({ own, disabled }: { own: MyProfile; disabled: boolean }) {
  const { nitro, theme, inherited: mainTheme, palette } = own.form, server = !!own.guild;
  const styleSeen = useDiscoveryContentDismissed(DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_NEW_BADGE_PROFILE_PAGE);
  const colors = theme ?? mainTheme ?? palette;
  return <>
    <StyleGroup heading={t("x5CoXR")} disabled={disabled}><WearTile own={own} kind={2} disabled={disabled} /></StyleGroup>
    <StyleGroup heading={t("50Nwpc")} disabled={disabled}><ImageTile own={own} field="avatar" disabled={disabled} /><WearTile own={own} kind={0} disabled={disabled} /></StyleGroup>
    {nitro || server ? <>
      <StyleGroup heading={t("NEzEws")} nitro disabled={disabled} badge={!styleSeen && !disabled && <NewBadge />}><NameStyleTile own={own} disabled={disabled} /></StyleGroup>
      <StyleGroup heading={t("Zenogr")} nitro disabled={disabled}>
        <ThemeTile label={t("DMeO2X")} colors={colors} palette={palette} disabled={disabled} change={(themeColors) => own.edit({ themeColors })}
          clear={server && theme ? { type: "reset", label: t("L+GmoR"), run: () => own.edit({ themeColors: null }) } : undefined} />
        <ImageTile own={own} field="banner" disabled={disabled} />
      </StyleGroup>
    </> : <StyleGroup heading={t("/X3fkf")} disabled={disabled}><BannerColorTile own={own} disabled={disabled} /></StyleGroup>}
    <StyleGroup heading={t("Vfbar/")} disabled={disabled}><WearTile own={own} kind={1} disabled={disabled} /><WearTile own={own} kind={3} disabled={disabled} /></StyleGroup>
  </>;
}

function TrialStyles({ own }: { own: MyProfile }) {
  const { preview, look, form } = own, { active, trial } = preview;
  const colors = active && look.themeColors ? look.themeColors : form.palette;
  const start = (picker: "avatar" | "banner" | "style") => () => { if (!active) preview.shuffle(); own.pick(picker); };
  return <>
    <StyleGroup heading={t("NEzEws")}><StyleTile label={t("3XtTTE")} action={t("lsjENp")} shape="tall" value={nameStyleValue(active ? look.styles : null)} open={start("style")}>
      <Text variant="heading-xl/semibold" lineClamp={1}><StyledName name={look.name} styles={active ? look.styles : undefined} preview /></Text></StyleTile></StyleGroup>
    <StyleGroup heading={t("DMeO2X")}><ThemeTile label={t("/WsW/1")} shape="tall" colors={colors} palette={form.palette}
      change={(themeColors) => { if (!active) preview.shuffle(); preview.change({ themeColors }); }} /></StyleGroup>
    <StyleGroup heading={t("Vgdusv")}><StyleTile label={t("1SrATP")} action={t("W86r+Q")} shape="tall" overlay value={imageValue("banner", trial.banner, active ? look.banner : null, shortened(trial.bannerDescription))} open={start("banner")}>
      {active && look.banner ? <img alt="" src={look.banner} className="pe-fill" /> : <div className="pe-fill" style={{ background: rgbHex(form.palette[0]) }} />}</StyleTile></StyleGroup>
    <StyleGroup heading={t("Dt3ZUr")}><StyleTile label={t("nP3V/U")} action={t("4OynCD")} shape="tall" value={imageValue("avatar", trial.avatar, own.user.avatar, trial.avatarDescription)} open={start("avatar")}>
      <img alt="" src={look.avatar} className="pe-avatar" /></StyleTile></StyleGroup>
  </>;
}

function ServerNotice() {
  const [dismissed, setDismissed] = useState(() => readJSON(NOTICE, false));
  if (dismissed) return null;
  return <div className="pe-notice"><Text variant="body-sm/normal">{t("gBIG/N")}</Text>
    <button type="button" className="wc-focus-ring" aria-label={t("rSe9ra")} onClick={() => { writeJSON(NOTICE, true); setDismissed(true); }}><XSmallIcon size="refresh_sm" color="currentColor" /></button>
  </div>;
}

function BuyNitro({ children }: { children: string }) {
  const premium = !!useCurrentUser()?.premium_type;
  return <NitroButton size="small" fullWidth onClick={openNitroPurchase}>{premium ? t("AfRWI8") : children}</NitroButton>;
}

function TrialOffer() {
  const { trial, now } = useNitroOffer(), plan = trial?.subscription_trial;
  if (!plan || plan.sku_id !== nitroSKU) return <BuyNitro>{t("pj0XBN")}</BuyNitro>;
  return <div className="pe-offer"><h3 className="hiddenVisually">{t("IBYG5U")}</h3>
    <div className="pe-trialDivider" aria-hidden><TextBadge expressive>{t("IBYG5U")}</TextBadge></div>
    <Text variant="body-sm/medium">{tx("fF+cgd", { onClick: "nitro", $link: (children, key) => <NitroLink key={key}>{children}</NitroLink> })}</Text>
    <NitroButton size="small" fullWidth onClick={openNitroPurchase}>{trialFree(plan)}</NitroButton>
    <Text variant="body-xs/normal" color="text-muted" className="pe-offerEnds">{offerEnds({ trial }, now)}</Text>
  </div>;
}

function NitroLink({ children }: { children: ReactNode }) {
  return <Anchor onClick={() => navigate("/store")}>{children}</Anchor>;
}

const LockDivider = () => <div className="pe-lockDivider"><span><LockIcon size="xs" color="currentColor" /></span></div>;

function ServerOffer() {
  return <div className="pe-serverOffer">
    <div><Text variant="body-md/medium">{t("bO0TOe")}</Text>
      <Text variant="body-xs/medium">{tx("3PujdE", { $link: (children, key) => <NitroLink key={key}>{children}</NitroLink> })}</Text></div>
    <BuyNitro>{t("7IWwak")}</BuyNitro><LockDivider />
  </div>;
}

function Preview({ own }: { own: MyProfile }) {
  return <>
    <div className="pe-previewHead">
      <Tooltip text={t("13/7kX")}><button type="button" autoFocus className="pe-icon wc-focus-ring" aria-label={t("4IYwrw")} onClick={own.preview.exit}><ArrowSmallLeftIcon size="sm" color="currentColor" /></button></Tooltip>
      <Text variant="body-md/medium">{t("PxUx8e")}</Text>
      <Text variant="body-sm/normal">{t("X0ir7L")}</Text>
      <Button size="small" variant="secondary" fullWidth icon={DiceIcon} aria-description={t("bBRdiB")} onClick={own.preview.shuffle}>{t("VzqqFC")}</Button>
    </div>
    <div className="pe-sections"><TrialStyles own={own} /><TrialOffer /></div>
  </>;
}

function Hidden() {
  return <div className="pe-hidden"><Text variant="body-sm/medium" color="text-strong">{t("JFY17v")}</Text>
    <Button fullWidth variant="secondary" onClick={() => setStreamerMode({ enabled: false })}>{t("R9GHya")}</Button></div>;
}

function Sections({ own }: { own: MyProfile }) {
  const { nitro } = own.form, server = !!own.guild;
  return <div className="pe-sections">
    {server && (nitro ? <ServerNotice /> : <ServerOffer />)}
    {nitro && <Text variant="body-xs/normal" color="text-subtle" className="pe-keyboardNotice" aria-hidden>{tx("kYv9DM", { nitroIconHook: () => <NitroWheelIcon size="xxs" color="currentColor" /> })}</Text>}
    <Styles own={own} disabled={own.disabled || server && !nitro} />
    {!nitro && !server && <div className="pe-trial" role="group" aria-labelledby={`${PANEL}-trial`}>
      <LockDivider />
      <div className="pe-trialIntro"><Text id={`${PANEL}-trial`} variant="body-md/normal">{tx("TmfgI2", { $link: (children, key) => <NitroLink key={key}>{children}</NitroLink> })}</Text>
        <Button size="small" fullWidth icon={EyeIcon} onClick={own.preview.shuffle}>{t("PxUx8e")}</Button></div>
      <TrialStyles own={own} />
    </div>}
    {!nitro && !server && <TrialOffer />}
  </div>;
}

export function StylesPanel({ own, collapse }: { own: MyProfile; collapse(): void }) {
  return <aside id={PANEL} className="pe-panel" aria-label={t("L+ch00")} aria-busy={own.disabled}>
    {own.preview.active ? <Preview own={own} /> : <>
      <header className="pe-panelHead"><ProfileSelect own={own} />
        <Tooltip text={t("l/A351")}><button type="button" className="pe-icon wc-focus-ring" aria-label={t("l/A351")} aria-controls={PANEL} aria-expanded onClick={collapse}>
          <DoubleChevronSmallRightIcon size="sm" color="currentColor" /></button></Tooltip></header>
      {own.hidden ? <Hidden /> : <Sections own={own} />}
    </>}
  </aside>;
}

export function ShowStyles({ expand }: { expand(): void }) {
  return <Tooltip text={t("Qn47Ud")} delay={150}><button type="button" className="pe-expand wc-focus-ring" aria-label={t("Qn47Ud")} aria-expanded={false} aria-controls={PANEL} onClick={expand}>
    <PaintbrushThinIcon size="sm" color="currentColor" /></button></Tooltip>;
}
