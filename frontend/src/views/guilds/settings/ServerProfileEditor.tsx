import { useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Spinner, Text, TextArea, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { loadServerProfile, saveServerProfile } from "@/stores/actions/serverProfile";
import {
  profileChanged, profileDraft, profileVisibility, publicProfile, validProfileName, type ProfileDraft, type ServerProfile,
} from "@/stores/actions/serverProfileData";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { rgbHex } from "@/utils/profileColors";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { CropImage } from "@/views/settings/ProfileImagePicker";
import { ToggleSetting } from "@/views/settings/ui";
import { DESCRIPTION_LIMIT, NAME_LIMIT } from "@/stores/actions/serverProfileData";
import type { ServerEditorProps } from "./ServerEditor";
import { PrivateProfilePreview, ProfileBannerPicker, ProfileTraits, ServerProfilePreview, profileBanner, profileIcon } from "./ServerProfileFields";
import { ServerProfileGames } from "./ServerProfileGames";
import { imageError } from "@/views/menus/imageError";
import "./serverProfileEditor.css";

interface LoadedProfile {
  session: PrivatePanelSession;
  profile: ServerProfile;
}

export default function ServerProfileEditor(props: ServerEditorProps) {
  const { guild: { id }, onState } = props;
  const [loaded, setLoaded] = useState<LoadedProfile | "error">();
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    let active = true;
    setLoaded(undefined);
    onState({ dirty: false, busy: false });
    async function load() {
      const session = privatePanelSession(() => active);
      const profile = await loadServerProfile(session, id);
      if (active) setLoaded({ session, profile });
    }
    void load().catch(() => { if (active) setLoaded("error"); });
    return () => { active = false; };
  }, [id, attempt, onState]);
  if (loaded === "error") return <div className="serverProfileLoad" role="alert">
    <Heading variant="heading-xl/semibold">{t("/n9BoR")}</Heading>
    <Text>{t("DwKFKd")}</Text>
    <Button onClick={() => retry((n) => n + 1)}>{t("w3ND8L")}</Button>
  </div>;
  if (!loaded || loaded.profile.id !== id) return <div className="serverProfileLoad"><Spinner /></div>;
  return <Editor {...props} {...loaded} />;
}

type EditorProps = ServerEditorProps & LoadedProfile;

function useProfileDraft({ guild, busy, onState, session, profile }: EditorProps) {
  const [saved, setSaved] = useState(() => ({ profile, fields: profileDraft(profile) }));
  const [draft, setDraft] = useState(saved.fields);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [crop, setCrop] = useState<File>();
  const [filename, setFilename] = useState("");
  const pending = useRef(false);
  const connected = useLurkingStore((state) => state.connected);
  const editable = useAccess(() => canEditServerProfile(guild.id)) && connected;
  const discoverable = guild.features.includes("DISCOVERABLE");
  const working = saving || uploading || !!crop;
  const disabled = !editable || busy || working;
  const dirty = profileChanged(saved.fields, draft);
  const invalid = !validProfileName(draft.name);
  useLayoutEffect(() => { onState({ dirty, busy: working }); }, [onState, dirty, working]);

  function change(fields: Partial<ProfileDraft>) {
    if (pending.current || busy || !canEditServerProfile(guild.id)) return;
    try { session.assertCurrent(); }
    catch { setError(t("RW4lJz")); return; }
    setError("");
    setDraft((current) => ({ ...current, ...fields }));
  }
  async function uploadBanner(image: File) {
    if (disabled || pending.current || !discoverable) return;
    pending.current = true;
    setUploading(true);
    setError("");
    try {
      const custom_banner = await readGuildSpaceImage(image);
      session.assertCurrent();
      if (!canEditServerProfile(guild.id)) throw new Error(t("RW4lJz"));
      setDraft((current) => ({ ...current, custom_banner }));
    } catch (cause) {
      setError(imageError(cause));
    } finally {
      pending.current = false;
      setUploading(false);
    }
  }
  function reset() {
    setDraft(saved.fields);
    setFilename("");
    setError("");
  }
  async function save() {
    if (pending.current || disabled || invalid || !dirty) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const updated = await saveServerProfile(session, saved.profile, draft);
      session.assertCurrent();
      const fields = profileDraft(updated);
      setSaved({ profile: updated, fields });
      setDraft(fields);
      setFilename("");
    } catch {
      setError(t(canEditServerProfile(guild.id) ? "Sd9D/R" : "RW4lJz"));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return { saved, draft, editable, discoverable, working, disabled, dirty, invalid, saving, uploading, error,
    crop, setCrop, filename, setFilename, change, uploadBanner, save, reset };
}

function Editor(props: EditorProps) {
  const { guild, section, navigate, busy, session } = props;
  const { saved, draft, editable, discoverable, working, disabled, dirty, invalid, saving, uploading, error,
    crop, setCrop, filename, setFilename, change, uploadBanner, save, reset } = useProfileDraft(props);
  const file = useRef<HTMLInputElement>(null);
  const visibility = useRef<HTMLDivElement>(null);
  const visible = publicProfile(draft.visibility);
  const icon = profileIcon(guild.id, draft.icon);
  const banner = discoverable ? profileBanner(guild.id, draft.custom_banner) : undefined;
  const [primary] = useAvatarPalette(icon);
  const iconColor = icon ? rgbHex(primary) : "var(--guild-profile-banner-background-default)";
  const editIcon = () => file.current?.click();
  useLayoutEffect(() => {
    if (section !== "profile-visibility") return;
    const frame = requestAnimationFrame(() => visibility.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [section]);
  return <div className="serverProfileEditor">
    <div className="serverProfileColumns">
      <div className="serverProfileControls">
        <header>
          <Heading variant="heading-lg/semibold">{t("txdaxf")}</Heading>
          <Text variant="body-sm/medium">{t("5PGZWS")}</Text>
        </header>
        <TextInput label={t("X56QcF")} value={draft.name} disabled={disabled} maxLength={NAME_LIMIT} onChange={(name) => change({ name })}
          error={invalid ? t("ONSqYd", { min: 2, max: NAME_LIMIT }) : undefined} />
        <div className="serverProfileField">
          <Text variant="body-md/medium" color="text-strong">{t("FkQnxJ")}</Text>
          <Text variant="body-sm/normal" color="text-subtle">{t("KjkA0W")}</Text>
          <div className="serverProfileIconActions">
            <input ref={file} type="file" hidden disabled={disabled} accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event) => {
              setCrop(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }} />
            <Button size="small" disabled={disabled} aria-label={filename ? t("bg+LTO", { filename }) : undefined} onClick={editIcon}>{t("r3JdsT")}</Button>
            {draft.icon && <Button size="small" variant="critical-secondary" disabled={disabled} onClick={() => {
              change({ icon: null });
              setFilename("");
            }}>{t("x8AlTm")}</Button>}
          </div>
          {crop && <CropImage field="guild-icon" file={crop} canAnimate={guild.features.includes("ANIMATED_ICON")} onClose={() => setCrop(undefined)}
            onApply={(icon) => { change({ icon }); setFilename(crop.name); setCrop(undefined); }} />}
        </div>
        <ProfileBannerPicker color={draft.brand_color_primary} iconColor={iconColor} banner={banner} discoverable={discoverable} disabled={disabled}
          chooseColor={(brand_color_primary) => change({ brand_color_primary, custom_banner: null })} upload={uploadBanner} />
        <ProfileTraits guildId={guild.id} traits={draft.traits} disabled={disabled} change={(traits) => change({ traits })} />
        <TextArea label={t("Z27SCb")} description={t("pw0MIk")} value={draft.description} placeholder={t("Nvfowl")} disabled={disabled}
          rows={4} maxLength={DESCRIPTION_LIMIT} showCharacterCount onChange={(description) => change({ description })} />
        <ServerProfileGames session={session} guildId={guild.id} ids={draft.game_application_ids} disabled={disabled}
          change={(game_application_ids) => change({ game_application_ids })} />
        <div className="serverProfileVisibility" ref={visibility}>
          <div>
            <ToggleSetting title={t("fjHWen")} subtitle={t("J1YOV6")} value={!visible} disabled={disabled || discoverable}
              onChange={(value) => change({ visibility: profileVisibility(value, saved.profile.visibility) })} />
            {discoverable && <Text variant="body-xs/normal" color="text-muted">{tx("R8jY9g", {
              accessLink: (children, key) => editable ? <button type="button" className="guildSafetyLink" key={key} disabled={busy || working}
                onClick={() => navigate("access-discoverable")}>{children}</button> : children,
            })}</Text>}
          </div>
          <PrivateProfilePreview hidden={visible} />
        </div>
      </div>
      <ServerProfilePreview profile={saved.profile} draft={draft} icon={icon} iconColor={iconColor} banner={banner} editIcon={disabled ? undefined : editIcon} />
    </div>
    {(dirty || error || uploading) && <div className="serverEditorNotice">
      {error ? <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{error}</Text> :
        uploading ? <Spinner /> : <Text role="status" variant="body-sm/medium">{t("GP7JLE")}</Text>}
      <Button variant="link" disabled={busy || working} onClick={reset}>{t("Rtib2H")}</Button>
      <Button submitting={saving} disabled={disabled || invalid || !dirty} onClick={save}>{t("XYBEaV")}</Button>
    </div>}
  </div>;
}
