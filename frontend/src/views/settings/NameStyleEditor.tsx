import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Anchor, Avatar, Button, Heading, Modal, Text, Tooltip, cx } from "@/components/common";
import { CircleInformationIcon, DiceIcon, NitroWheelIcon, ThemeDarkIcon, ThemeLightIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { useLurkingStore } from "@/stores/lurking";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { displayAvatarURL, userAvatarURL, userBannerURL } from "@/utils";
import { saveProfile } from "@/stores/actions/account";
import { effectLabels, fontLabels, styleDescription, type StyleSource } from "@/views/profile/look";
import { nameDefaults, nameEffects, nameFonts, randomNameStyle, sameNameStyle, validNameStyle,
  type NameEffect, type NameFont, type NameStyle } from "@/utils/displayNameOptions";
import { profileThemeColors } from "@/utils/profileColors";
import { DMNameplate, useDMNameplateEligible } from "@/views/guilds/DMIdentity";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NameTheme, StyledName } from "@/views/profile/StyledName";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { NameStyleColors } from "./NameStyleColors";
import { ProfilePreview, type PreviewProfile } from "./ProfilePreview";
import { navigateSwatches } from "./ThemeGallery";
import { getEffectiveTheme, useLocalPrefs } from "./prefs";
import { openSettings } from "./store";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import "./nameStyleEditor.css";

function Attribution({ source }: { source: StyleSource }) {
  const { owner, style } = source;
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const name = owner.global_name || (hideInfo ? t("FDIKss") : owner.username);
  return <div className="nameStyleAttribution">
    <Avatar size={32} src={userAvatarURL(owner, false, 32)} aria-hidden />
    <div><Text variant="body-md/medium">{tx("gYzaCr", { displayNameHook: (_text, key) =>
      <StyledName key={key} name={name} styles={style} preview animated /> })}</Text>
      <Text variant="body-xs/normal" color="text-subtle">{styleDescription(style)}</Text>
    </div>
  </div>;
}

function StylePreviews({ profile }: { profile: PreviewProfile }) {
  const [light, setLight] = useState(() => getEffectiveTheme() === "light");
  const { user, name, styles, avatar, guildId, banner } = profile;
  const active = useDMNameplateEligible(user, true);
  const mode = light ? "light" : "dark";
  return <NameTheme value={mode}><section className={`nameStylePreview theme-${mode}`} aria-label={t("zoh6MT")}>
    {banner && <div className="nameStyleBackdrop" style={{ backgroundImage: `url("${banner}")` }} />}
    <div className="nameStyleCards">
      <ProfilePreview profile={profile} mode={mode} />
      <div className="nameStyleSampleMessage">
        <Avatar src={avatar} decoration={profile.decoration} size={40} aria-label={name} />
        <div><StyledName className="nameStyleSampleName" name={name} styles={styles} effects={!guildId} preview animated />
          <Text variant="body-md/normal">{t("h5Cuej")}</Text></div>
      </div>
      <div className="nameStyleSampleRow">
        <DMNameplate user={user} active={active} />
        <div className="dmtext_layout"><Avatar src={avatar} decoration={profile.decoration} size={32} status="online" aria-label={name} />
          <StyledName name={name} className="nameStyleSampleName" styles={styles} effects={!guildId} preview animated />
        </div>
      </div>
    </div>
    <div className="nameStyleThemeBar">
      <Text variant="body-xs/normal" color="text-muted">{tx("prQba8", { helpArticleLink: "https://support.discord.com/hc/articles/33833879643927" })}</Text>
      <div className="nameStyleModes">
        <button type="button" className="wc-focus-ring" aria-label={t("b8Cei3")} aria-pressed={!light} onClick={() => setLight(false)}><ThemeDarkIcon size="sm" /></button>
        <button type="button" className="wc-focus-ring" aria-label={t("K2sFfo")} aria-pressed={light} onClick={() => setLight(true)}><ThemeLightIcon size="sm" /></button>
      </div>
    </div>
  </section></NameTheme>;
}

function Choices<T extends number>({ title, ids, value, labels, choose, fonts = false }: {
  title: string; ids: readonly T[]; value: T; labels: Record<T, MessageKey>; choose: (value: T) => void; fonts?: boolean;
}) {
  const [seen, setSeen] = useState(() => Number(localStorage.getItem("displayNameStylesSeen")));
  const bit = (id: number) => 1 << (fonts ? id : id + 16);
  return <section>
    <Heading variant="heading-sm/semibold">{title}<NitroWheelIcon size="xs" /></Heading>
    <div className={cx("nameStyleTiles", fonts && "nameStyleFonts")} style={{ "--tile-columns": Math.ceil(ids.length / (fonts ? 3 : 2)) } as CSSProperties} role="radiogroup" aria-label={title} onKeyDown={navigateSwatches}>
      {ids.map((id) => {
        const label = t(labels[id]);
        const fresh = (fonts ? id >= 13 : id === 8 || id === 7) && !(seen & bit(id));
        const sample = fonts ? { font_id: id, effect_id: 1, colors: [] }
          : { font_id: 11, effect_id: id, colors: nameDefaults[id as NameEffect] };
        return <Tooltip key={id} text={label}>
          <button type="button" role="radio" className="wc-focus-ring" aria-label={label} aria-checked={id === value}
            tabIndex={id === value ? 0 : -1} onClick={() => {
              choose(id);
              if (fresh) {
                const next = Number(localStorage.getItem("displayNameStylesSeen")) | bit(id);
                setSeen(next);
                localStorage.setItem("displayNameStylesSeen", String(next));
              }
            }}>
            <StyledName name={fonts ? "Gg" : label} styles={sample} preview animated />
            {fresh && <i aria-hidden />}
          </button>
        </Tooltip>;
      })}
    </div>
  </section>;
}

interface EditorProps {
  profile: PreviewProfile;
  apply: (style: NameStyle) => void;
  close: () => void;
  source?: StyleSource;
  busy?: boolean;
  failed?: boolean;
}

export function NameStyleEditor({ profile, apply, close, source, busy, failed }: EditorProps) {
  const current = validNameStyle(profile.styles) ? profile.styles : null;
  const initial = source?.style ?? current;
  const [font, setFont] = useState<NameFont>(initial?.font_id ?? 11);
  const [effect, setEffect] = useState<NameEffect>(initial?.effect_id ?? 1);
  const [palettes, setPalettes] = useState<Partial<Record<NameEffect, number[]>>>(() => initial ? { [initial.effect_id]: initial.colors } : {});
  const colors = palettes[effect] ?? nameDefaults[effect];
  const styles = { font_id: font, effect_id: effect, colors };
  const changed = !sameNameStyle(styles, current);
  const canApply = changed || !!source;
  const nitro = profile.user.premium_type === 2;
  const attribution = source && sameNameStyle(styles, source.style);
  function surprise() {
    const next = randomNameStyle();
    setFont(next.font_id);
    setEffect(next.effect_id);
    setPalettes({ ...palettes, [next.effect_id]: next.colors });
  }
  function upgrade() { close(); openNitroPurchase(); }
  const footer = <div className="nameStyleFooter">
    {failed && <Text color="text-feedback-critical" role="alert">{t("iufib1")}</Text>}
    {attribution && <Attribution source={source} />}
    {!nitro && !attribution && <div className="nameStyleOffer"><Tooltip text={t("5AFxuK")}><span><NitroWheelIcon size="md" color="var(--icon-strong)" /></span></Tooltip>
      <Text variant="body-md/medium">{tx("PWf0xS", { $link: (children, key) =>
        <Anchor key={key} onClick={upgrade}>{children}</Anchor> })}</Text></div>}
    <div className="nameStyleActions">
      <Button variant="secondary" icon={DiceIcon} disabled={busy} onClick={surprise}>{t("NOGFds")}</Button>
      {nitro ? <Tooltip text={t("cVTpnj")} shouldShow={!canApply} labelChild={false}><span><Button fullWidth disabled={!canApply || busy} submitting={busy}
        onClick={() => { if (changed) apply(styles); if (!source || !changed) close(); }}>{t("1Qm822")}</Button></span></Tooltip>
        : <Button icon={NitroWheelIcon} onClick={upgrade}>{t("nkdUym")}</Button>}
    </div>
  </div>;
  return <Modal aria-label={t("ZPMAlX")} size="large" className="nameStyleEditor" onClose={close} dismissable={!busy} footer={footer}>
    <div className="nameStyleSelection" inert={busy}>
      <Heading variant="heading-lg/semibold">{t("ZPMAlX")}</Heading>
      <Choices fonts title={t("nP0ngb")} ids={nameFonts} value={font} labels={fontLabels} choose={setFont} />
      {font !== 11 && /\P{Script=Latin}/u.test(profile.name.replaceAll(/\P{L}/gu, "")) &&
        <div className="nameStyleWarning"><CircleInformationIcon size="lg" /><Text variant="body-sm/normal" color="text-subtle">{t("+O1xL2")}</Text></div>}
      <Choices title={t("1wilM1")} ids={nameEffects} value={effect} labels={effectLabels} choose={setEffect} />
      <section><Heading variant="heading-sm/semibold">{t("JOpi7z")}<NitroWheelIcon size="xs" /></Heading>
        <NameStyleColors key={effect} effect={effect} colors={colors} change={(next) => setPalettes({ ...palettes, [effect]: next })} />
      </section>
    </div>
    <StylePreviews profile={{ ...profile, styles }} />
  </Modal>;
}

export function StandaloneNameEditor({ close, source, signal }: { close(): void; source?: StyleSource; signal?: AbortSignal }) {
  const user = useCurrentUser();
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.generation);
  const [owner] = useState(() => ({ id: user?.id, auth, generation }));
  const avatar = user ? displayAvatarURL(user, undefined, undefined, true, 80) : "";
  const palette = useAvatarPalette(avatar);
  const mounted = useRef(false);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const blocked = useRelationshipStore(() => !!source && isBlockedOrIgnored(source.owner.id));
  const enabled = useLocalPrefs((s) => !source || s.displayNameStylesEnabled && !s.highContrastMode);
  const active = !!user && owner.id === user.id && owner.auth === auth && owner.generation === generation && !signal?.aborted && enabled && !blocked;
  useEffect(() => {
    if (!active) { close(); return; }
    signal?.addEventListener("abort", close);
    return () => signal?.removeEventListener("abort", close);
  }, [active, signal, close]);
  if (!active) return null;
  const username = hideInfo ? t("FDIKss") : user.username;
  const themeColors = user.premium_type === 2 ? profileThemeColors(user.theme_colors) ?? palette : null;
  function current() {
    const state = useUserStore.getState();
    if (source) {
      const prefs = useLocalPrefs.getState();
      if (isBlockedOrIgnored(source.owner.id) || !prefs.displayNameStylesEnabled || prefs.highContrastMode) return false;
    }
    return !signal?.aborted && state.currentUserId === owner.id && state.authSession === auth && useLurkingStore.getState().generation === generation;
  }
  async function apply(style: NameStyle) {
    if (!owner.id || !current() || pending.current) return;
    if (!source) {
      openSettings("profiles", { nameStyleDraft: () => current() ? style : undefined });
      return;
    }
    pending.current = true;
    setBusy(true);
    setFailed(false);
    const valid = () => mounted.current && current();
    try {
      await saveProfile(owner.id, undefined, { displayNameStyles: style }, valid);
      if (valid()) close();
    } catch {
      if (valid()) setFailed(true);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return <NameStyleEditor close={close} source={source} busy={busy} failed={failed} apply={(style) => void apply(style)}
    profile={{ user, avatar, username, themeColors, accent: themeColors?.[0] ?? user.accent_color ?? palette[0],
      name: user.global_name || username, pronouns: user.pronouns ?? "", banner: userBannerURL(user.id, user.banner, true), styles: user.display_name_styles }} />;
}
