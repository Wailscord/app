import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Modal, Spinner, Text, TextInput, Tooltip } from "@/components/common";
import { SaveBar } from "./SaveBar";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t, tx } from "@/i18n";
import { BoostGemIcon, BoostTier2Icon, ImagePlusIcon, PencilIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { inviteLink } from "@/stores/actions/invites";
import { DiscordAPIError } from "@/stores/actions/messages";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { boostConflict, boostFields, loadBoostVanity, saveBoostPerks, type BoostChanges, type BoostVanity } from "@/stores/actions/serverBoostPerks";
import { boostImages, canChangeBoostImage, validVanityCode, vanityLimit, type BoostImage } from "@/stores/actions/serverBoostPerksPolicy";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import { guildBannerURL, guildSplashURL } from "@/utils/cdn";
import { animatedImage } from "@/utils/imageType";
import { Permissions } from "@/utils/permissions";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { boostLevelName } from "@/views/guildSpace/boosts/model";
import { downloadProfileImage } from "@/views/settings/profileAsset";
import { GifBrowser, ImageSources } from "@/views/settings/ProfileImagePicker";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ToggleSetting } from "@/views/settings/ui";
import { ImageCrop } from "@/views/imageCrop/ImageCrop";
import { BoostPreviewBar } from "./BoostUpsell";
import { ImageUploader, imageTypes } from "./ImageUploader";
import { openPerkUpsell } from "./PerkUpsell";
import { StreamerHidden } from "./StreamerHidden";
import type { ServerEditorProps } from "./ServerEditor";
import "./serverBoostPerks.css";

const progressLight = "05acf6b46b4f51bf327d5eebb8c689604b37656529247b6d9984131f1a8d286c";
const progressDark = "b8d65794b7cc0b9eeca2f0842d619d0da7f31312a984da6146429bc1570995fc";
const article = (id: string) => `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/${id}`;
const anchor = (children: ReactNode, key: string, href?: string) => <Anchor key={key} href={href}>{children}</Anchor>;

function vanityError(code?: number) {
  switch (code) {
    case 10003: return t("ETCmRa");
    case 50013: return t("lXtut1");
    case 50001: return t("TAXOKw");
    case 20040: return t("ZpuxVs");
    case 20044: return t("tSBmIv");
    case 20045: return t("w+yGQT");
    default: return t("ckQidX");
  }
}

interface Perk {
  unlocked: boolean;
  disabled: boolean;
  boost: () => void;
}

function PerkBadge({ unlocked, disabled, boost, tier }: Perk & { tier: 1 | 2 | 3 }) {
  const label = t(unlocked ? "0O+87i" : tier === 1 ? "xRjU1V" : tier === 2 ? "C7e2Bo" : "avGxmk");
  const content = <><BoostGemIcon size="custom" width={14} height={14} color={unlocked ? "var(--guild-boosting-pink)" : "currentColor"} aria-hidden />
    <Text tag="span" variant="body-sm/medium" color="inherit">{label}</Text></>;
  return <Tooltip text={t(unlocked ? "hUgjyP" : "L2wYYj")} position="left">
    {unlocked ? <span className="serverPerkBadge">{content}</span> :
      <button type="button" className="serverPerkBadge wc-focus-ring" disabled={disabled} onClick={boost}>{content}</button>}
  </Tooltip>;
}

function Unlock({ disabled, boost }: Pick<Perk, "disabled" | "boost">) {
  return <Button className="serverPerkAction" variant="expressive" icon={BoostTier2Icon} disabled={disabled} onClick={boost}>{t("+7XY31")}</Button>;
}

function BannerSources({ animated, upload, choose, close }: { animated: boolean; upload(): void; choose(file: File): void; close(): void }) {
  const lifetime = useRef<AbortController | null>(null);
  const [gifs, setGifs] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  async function select(url?: string) {
    const signal = lifetime.current?.signal;
    if (busy || !signal || signal.aborted) return;
    setBusy(true); setFailed(false);
    try {
      const file = await downloadProfileImage(url, signal, "banner");
      if (!signal.aborted) { close(); choose(file); }
    } catch { if (!signal.aborted) { setBusy(false); setFailed(true); } }
  }
  return <Modal key={gifs ? "gif" : "sources"} title={t(gifs ? "xsC+/y" : "yG2pUi")} className="profileImageSelection" onClose={close}>
    {gifs ? <GifBrowser busy={busy} select={(url) => void select(url)} /> : <ImageSources field="server" disabled={busy} browse={() => setGifs(true)} upload={() => { close(); upload(); }}
      perks={{ upload: { unlocked: true, level: boostLevelName(2) }, gif: { unlocked: animated, level: boostLevelName(3) } }} />}
    {busy && <Spinner aria-label={t("pfChQr")} />}
    {failed && <Text color="text-feedback-critical" role="alert">{t("Mt8yDB")}</Text>}
  </Modal>;
}

function Background({ field, preview, choose, remove, animated = false, ...perk }: Perk & {
  field: BoostImage; preview?: string; animated?: boolean; choose(file: File): void; remove(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [selecting, setSelecting] = useState(false);
  const banner = field === "banner";
  const title = t(banner ? "0r0AzF" : "tzGY0q");
  const open = () => { if (!perk.unlocked) perk.boost(); else if (banner) setSelecting(true); else input.current?.click(); };
  const Icon = preview ? PencilIcon : ImagePlusIcon;
  const light = useUserSetting(getTheme) === "light";
  const icon = <Icon size="custom" width={18} height={18} color={`var(--primary-${light ? 500 : 400})`} />;
  return <section className="serverPerkColumns" aria-label={title}>
    <div>
      <Heading level={3} variant="heading-sm/medium" className="serverPerkTitle">{title}<PerkBadge tier={banner ? 2 : 1} {...perk} /></Heading>
      <Text variant="body-sm/medium" color="text-subtle" className="serverPerkText">{t(banner ? "UfqmIb" : "F7bbrh")}</Text>
      <Text variant="body-sm/medium" color="text-subtle" className="serverPerkText">{tx(banner ? "vBcWUv" : "ZYA9PV", {
        articleURL: article(banner ? "360028716472" : "4415841146391"), $link: anchor,
      })}</Text>
      {perk.unlocked ? <>
        <input hidden ref={input} type="file" accept={imageTypes} disabled={perk.disabled} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) choose(file);
        }} />
        <Button className="serverPerkAction" onClick={open} disabled={perk.disabled}>{t("yG2pUi")}</Button>
      </> : <Unlock {...perk} />}
    </div>
    <div className="serverPerkUploader" data-locked={!perk.unlocked || perk.disabled}>
      <ImageUploader className="serverPerkImage" src={preview} hint={t("uPvxqJ")} showIcon icon={icon} concealed={!perk.unlocked} disabled={perk.disabled} onOpen={open} />
      {preview && perk.unlocked && !perk.disabled && <button type="button" className="serverPerkRemove wc-focus-ring" onClick={remove}>{t("N86XcP")}</button>}
    </div>
    {selecting && <BannerSources animated={animated} upload={() => input.current?.click()} choose={choose} close={() => setSelecting(false)} />}
  </section>;
}

function InviteCard({ value, original, disabled, error, uses, change }: {
  value: string; original: string; disabled: boolean; error?: string; uses?: number; change(code: string): void;
}) {
  const url = inviteLink(original);
  return <>
    <div className="serverPerkInviteCard">
      <div>
        <Heading level={4} variant="heading-xs/semibold" color="text-default">{t("6oJyq5")}</Heading>
        {value && uses != null && <Text variant="body-sm/medium" color="text-subtle">{t("MVWOUY", { uses: value === original ? uses : 0 })}</Text>}
      </div>
      <TextInput value={value} prefix={inviteLink("")} aria-label={t("6oJyq5")} autoComplete="off" spellCheck={false}
        error={error} disabled={disabled} maxLength={vanityLimit} onChange={(code) => change(code.replaceAll(" ", "-"))} />
      {original && <Button className="serverPerkRemoveLink" variant="critical-secondary" disabled={disabled || !value} onClick={() => change("")}>{t("3ggb6K")}</Button>}
    </div>
    {original && <Text variant="body-sm/medium" color="text-subtle" className="serverPerkVanityInfo">{tx("1qTOvn", { urlText: url, urlValue: url, $link: anchor })}</Text>}
  </>;
}

type FormProps = ServerEditorProps & { manager: boolean; admin: boolean };

function useVanity({ guild, section, admin, busy }: FormProps, session: PrivatePanelSession | null, saving: boolean) {
  const hidden = useStreamerMode(hideInstantInvites);
  const reduced = useReducedMotion();
  const target = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<BoostVanity>();
  const [loadError, setLoadError] = useState("");
  const [code, setCode] = useState<string>();
  const [codeError, setCodeError] = useState("");
  const allowed = admin && !hidden && guild.features.includes("VANITY_URL");
  const gatewayCode = allowed ? guild.vanity_url_code ?? "" : "";
  const original = loaded?.code;
  const dirty = allowed && loaded !== undefined && code !== undefined && code !== original;
  const invalid = dirty && !validVanityCode(code);
  const waiting = allowed && !loaded && !loadError;
  const id = guild.id;
  useLayoutEffect(() => {
    if (!allowed) {
      setLoaded(undefined);
      setLoadError("");
      setCode(undefined);
      setCodeError("");
    }
  }, [allowed]);
  useEffect(() => {
    if (!session || !allowed || busy || saving || dirty || original === gatewayCode || loadError) return;
    let active = true;
    setLoaded(undefined);
    void loadBoostVanity(session, id).then((value) => {
      if (active) setLoaded(value);
    }, (reason) => {
      if (active) setLoadError(reason instanceof DiscordAPIError && reason.code ? vanityError(reason.code) : t("4sILBU"));
    });
    return () => { active = false; };
  }, [allowed, busy, dirty, gatewayCode, id, loadError, original, saving, session]);
  useEffect(() => {
    if (section === "boost-perks-vanity" && !waiting) target.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }, [section, waiting, reduced]);
  function change(next?: string) {
    setCodeError("");
    setCode(next === original ? undefined : next);
  }
  const message = allowed ? invalid ? t("ckQidX") : codeError : "";
  function content(disabled: boolean, boost: () => void) {
    if (waiting) return <Spinner aria-label={t("pfChQr")} />;
    if (loadError) return <div role="alert" className="guildSettingsRow">{loadError}
      <Button variant="secondary" disabled={disabled} onClick={() => setLoadError("")}>{t("w3ND8L")}</Button>
    </div>;
    if (allowed && loaded) return <InviteCard original={loaded.code} value={code ?? loaded.code} uses={loaded.uses} disabled={disabled}
      error={message || (loaded.error && !dirty ? vanityError(loaded.error.code) : undefined)} change={change} />;
    const published = guild.vanity_url_code;
    if (guild.features.includes("GUILD_WEB_PAGE_VANITY_URL") && published && validVanityCode(published)) {
      return <InviteCard value={published} original={published} disabled change={change} />;
    }
    return <Unlock disabled={disabled} boost={boost} />;
  }
  return {
    message, allowed, hidden, target, content, invalid, dirty, conflict: dirty && original !== gatewayCode, change, setCodeError,
    edit: dirty ? { before: loaded.code, code, saved(value: BoostVanity) { setLoaded(value); change(); } } : undefined,
  };
}

function useBackgrounds(guild: ServerEditorProps["guild"], session: PrivatePanelSession | null, setError: (message: string) => void) {
  const { id, features } = guild;
  const [changes, setChanges] = useState<BoostChanges>();
  const [reading, setReading] = useState(false);
  const [crop, setCrop] = useState<{ file: File; source: string; before: string | null; preview?: boolean }>();
  function change<K extends keyof BoostChanges["before"]>(key: K, value: BoostChanges["before"][K]) {
    setError("");
    setChanges((previous) => {
      const patch = { ...previous?.patch };
      const before = !previous ? boostFields(guild) : key in patch ? previous.before : { ...previous.before, [key]: boostFields(guild)[key] };
      if (before[key] === value) delete patch[key];
      else patch[key] = value;
      return Object.keys(patch).length ? { before, patch } : undefined;
    });
  }
  function checkUpload(field: BoostImage, source: string, before: string | null) {
    session?.assertCurrent();
    const current = getGuild(id);
    return !!session && !!current && (current[field] ?? null) === before && canChangeBoostImage(current, field, source);
  }
  async function upload(field: BoostImage, file: File) {
    if (!session || reading || crop) return;
    const before = guild[field] ?? null;
    setError("");
    setReading(true);
    try {
      const source = await readGuildSpaceImage(file);
      if (checkUpload(field, source, before)) {
        if (field === "banner") setCrop({ file, source, before });
        else change(field, source);
      } else if (field === "banner" && animatedImage(source) && !features.includes("ANIMATED_BANNER")) {
        setCrop({ file, source, before, preview: true });
      } else setError(t("4sILBU"));
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : t("EaD/yr"));
    } finally { setReading(false); }
  }
  const modal = crop && <ImageCrop {...crop} kind="guild-banner" close={() => setCrop(undefined)}
    animatedNotice={crop.preview && <BoostPreviewBar boost={() => openPerkUpsell(guild, "animatedBanner", crop.source)} />} apply={(data) => {
    if (crop.preview && animatedImage(data)) openPerkUpsell(guild, "animatedBanner", data);
    else if (checkUpload("banner", data, crop.before)) change("banner", data);
    else setError(t("4sILBU"));
    setCrop(undefined);
  }} />;
  return { changes, setChanges, change, upload, modal, working: reading || !!crop };
}

function BoostForm(props: FormProps) {
  const { guild, busy, onState, manager, admin } = props;
  const mounted = useRef(false);
  const [session] = useState(() => manager ? privatePanelSession(() => mounted.current && canEditServerProfile(guild.id)) : null);
  const light = useUserSetting(getTheme) === "light";
  const reduced = useReducedMotion();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const vanity = useVanity(props, session, saving);
  const { changes, setChanges, change, upload, modal, working: uploading } = useBackgrounds(guild, session, setError);
  const dirty = vanity.dirty || !!changes;
  const working = saving || uploading;
  const disabled = !manager || busy || working;
  const conflict = !saving && (vanity.conflict || (!!changes && boostConflict(guild, changes)));
  const fields = { ...boostFields(guild), ...changes?.patch };
  const message = error || vanity.message || (conflict ? t("4sILBU") : "");

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => onState({ dirty, busy: working }), [onState, dirty, working]);
  function reset() {
    setChanges(undefined);
    vanity.change();
    setError("");
  }
  async function save() {
    if (!session || disabled || !dirty || vanity.invalid || conflict) return;
    setSaving(true);
    setError("");
    vanity.setCodeError("");
    let savingCode = vanity.dirty;
    const edit = vanity.edit;
    try {
      await saveBoostPerks(session, guild.id, changes, edit && { ...edit, saved(value) { savingCode = false; edit.saved(value); } });
      setChanges(undefined);
    } catch (reason) {
      if (savingCode && reason instanceof DiscordAPIError && reason.code) vanity.setCodeError(vanityError(reason.code));
      else setError(t("4sILBU"));
    } finally { setSaving(false); }
  }
  return <section className="serverBoostPerks">
    <Heading level={2} variant="heading-lg/semibold">{t("UKgg5N")}</Heading>
    <div className="serverPerkColumns">
      <div><ToggleSetting title={t("Dl4mJS")} subtitle={t("O87mwg")} value={fields.premium_progress_bar_enabled}
        disabled={disabled} onChange={(value) => change("premium_progress_bar_enabled", value)} /></div>
      <div><img className="serverPerkProgress" alt={t("UOJp5a")} src={proxied(`https://cdn.discordapp.com/assets/content/${light ? progressLight : progressDark}.png`)} /></div>
    </div>
    {boostImages.map((field) => {
      const value = fields[field];
      const preview = changes?.patch[field] ?? (value ? field === "banner" ? guildBannerURL(guild, !reduced && guild.features.includes("ANIMATED_BANNER")) : guildSplashURL(guild) : undefined);
      return <Background key={field} field={field} preview={preview} disabled={disabled} boost={() => openPerkUpsell(guild, field === "banner" ? "banner" : "invite")} unlocked={canChangeBoostImage(guild, field, null)}
        animated={guild.features.includes("ANIMATED_BANNER")} choose={(file) => void upload(field, file)} remove={() => change(field, null)} />;
    })}
    {admin && <div ref={vanity.target} className="serverPerkVanity">
      {vanity.hidden ? <StreamerHidden /> : <>
        <Heading level={3} variant="heading-sm/medium" className="serverPerkTitle">{t("5XZKy/")}<PerkBadge tier={3} unlocked={vanity.allowed} disabled={disabled} boost={() => openPerkUpsell(guild, "vanity")} /></Heading>
        <Text variant="body-sm/medium" color="text-subtle" className="serverPerkVanityText">{tx("koklFG", { helpCenterArticle: article("115001542132"), $link: anchor })}</Text>
        {vanity.content(disabled, () => openPerkUpsell(guild, "vanity"))}
      </>}
    </div>}
    <SaveBar open={dirty || !!message} error={message} submitting={saving} locked={busy || working}
      disabled={!dirty || vanity.invalid || conflict || disabled} onReset={reset} onSave={() => void save()} />
    {modal}
  </section>;
}

export default function ServerBoostPerks(props: ServerEditorProps) {
  const { guild } = props;
  const manager = useAccess(() => canEditServerProfile(guild.id));
  const admin = useAccess(() => manager && can(Permissions.ADMINISTRATOR, guild));
  return <BoostForm key={`${guild.id}:${manager}`} {...props} manager={manager} admin={admin} />;
}
