import { useRef, useState } from "react";
import { Button, Field, Modal, MultiSelect, Text, TextArea, TextInput, Tooltip, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t } from "@/i18n";
import { TrashIcon } from "@/icons";
import { errorText, proxied } from "@/platform/native";
import { useCan, useChannel, useGuild, useSortedRoles } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { cdnSize } from "@/utils/cdn";
import type { GuildSpaceWidgetProps } from "../widgetProps";
import { readGuildSpaceImage } from "../images";
import { ToggleSetting } from "@/views/settings/ui";
import { saveLeaderboardNotifications, saveWhiteboardRoles } from "./actions";
import { imageTextConfig, selectedActivityRoles } from "./model";

export function imageTextURL(guildId: string, widgetId: string, hash: string): string {
  const query = new URLSearchParams({ size: String(cdnSize(500 * (globalThis.devicePixelRatio ?? 1))) });
  if (hash.startsWith("a_")) query.set("animated", "true");
  return proxied(`https://cdn.discordapp.com/guild-space/${guildId}/image-text-widget/${widgetId}/${hash}.webp?${query}`) ?? "";
}
export function imageTextImage(props: GuildSpaceWidgetProps): string | null {
  const { config } = props.widget;
  if (props.mode === "edit" && config.image !== undefined) return typeof config.image === "string" ? config.image : null;
  return typeof config.image_hash === "string" ? imageTextURL(props.guildId, props.widget.id, config.image_hash) : null;
}

export function ImageTextEditor({ props, onClose }: { props: GuildSpaceWidgetProps; onClose: () => void }) {
  const { config } = props.widget;
  const [title, setTitle] = useState(typeof config.title === "string" ? config.title : "");
  const [text, setText] = useState(typeof config.text === "string" ? config.text : "");
  const [image, setImage] = useState<string | null | undefined>(typeof config.image === "string" || config.image === null ? config.image : undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null), ids = useFieldIds();
  const preview = image !== undefined ? image : imageTextImage(props);
  async function upload(file: File) {
    setError(""); setLoading(true);
    try {
      setImage(await readGuildSpaceImage(file));
    } catch (err) { setError(errorText(err)); }
    finally { setLoading(false); }
  }
  function save() {
    const next = imageTextConfig(config, title, text, image);
    if (!next) { setError(t("zleX9q")); return; }
    props.onCommitConfig?.(props.widget.id, next);
    onClose();
  }
  return <Modal title={props.widget.default_title} onClose={onClose} dismissable={!loading} footer={<>
    <Button variant="secondary" disabled={loading} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button disabled={loading || props.disabled} onClick={save}>{t("R3BPH+")}</Button>
  </>}>
    <div className="hubWidgetForm">
      <TextInput label={t("gnwWrx")} value={title} onChange={(value) => { setError(""); setTitle(value); }} maxLength={100} showCharacterCount />
      <Field ids={ids} label={t("X4IxWL")}>
        <div className="hubImagePicker">
          <input ref={picker} id={ids.controlId} type="file" hidden accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
          <Button variant="secondary" submitting={loading} onClick={() => picker.current?.click()}>{t("MsUY/S")}</Button>
          {preview && <><Tooltip text={t("N86XcP")}><Button variant="critical-secondary" icon={TrashIcon} aria-label={t("N86XcP")} onClick={() => { setError(""); setImage(null); }} /></Tooltip><img src={preview} alt="" /></>}
        </div>
      </Field>
      <TextArea label={t("COGMNC")} value={text} onChange={(value) => { setError(""); setText(value); }} rows={3} autosize maxLength={500} showCharacterCount />
      {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
    </div>
  </Modal>;
}

export function LeaderboardEditor({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  const guild = useGuild(guildId);
  const [enabled, setEnabled] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const allowed = useCan(Permissions.MANAGE_GUILD, guild);
  const disabled = !allowed || !guild?.system_channel_id || guild.system_channel_flags == null || saving;
  async function save() {
    if (disabled || guild?.system_channel_flags == null) return;
    if (enabled === undefined || enabled === ((guild.system_channel_flags & 1024) === 0)) { onClose(); return; }
    setSaving(true); setError("");
    try { await saveLeaderboardNotifications(guildId, enabled); onClose(); }
    catch (err) { setError(`${t("4FcF2j")} ${errorText(err)}`); setSaving(false); }
  }
  return <Modal title={t("btBTIw")} onClose={onClose} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={onClose}>{t("ETE/oC")}</Button><Button disabled={disabled} submitting={saving} onClick={() => void save()}>{t("R3BPH+")}</Button>
  </>}><div className="hubWidgetForm">
    <ToggleSetting title={t("v0iLIA")} subtitle={t("88c7ds")} value={enabled ?? ((guild?.system_channel_flags ?? 0) & 1024) === 0} onChange={setEnabled} disabled={disabled} />
    {!guild?.system_channel_id && <Text color="text-feedback-warning">{t("1hsDpi")}</Text>}
    {!allowed && <Text>{t("RW4lJz")}</Text>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div></Modal>;
}

export function WhiteboardEditor({ guildId, channelId, title, onClose }: { guildId: string; channelId?: string; title?: string; onClose: () => void }) {
  const ids = useFieldIds();
  const channel = useChannel(channelId);
  const roles = useSortedRoles(guildId).filter((role) => role.id !== guildId);
  const [selected, setSelected] = useState<string[]>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const permission = useCan(Permissions.MANAGE_ROLES, channel);
  const allowed = channel?.guild_id === guildId && permission;
  const value = selected ?? selectedActivityRoles(channel?.permission_overwrites ?? [], guildId);
  async function save() {
    if (!channel || !allowed || saving) return;
    setSaving(true); setError("");
    try { await saveWhiteboardRoles(channel.id, value); onClose(); }
    catch (err) { setError(`${t("xyCJYs")} ${errorText(err)}`); setSaving(false); }
  }
  return <Modal title={title ?? t("XXLbfv")} onClose={onClose} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={onClose}>{t("ETE/oC")}</Button><Button disabled={!allowed || saving} submitting={saving} onClick={() => void save()}>{t("R3BPH+")}</Button>
  </>}><div className="hubWidgetForm">
    <Field ids={ids} label={t("XXLbfv")} description={t("XrpYIG")} disabled={!allowed || saving}>
      <MultiSelect aria-label={t("XXLbfv")} placeholder={t("pp6WeD")} value={value} disabled={!allowed || saving} options={roles.map((role) => ({ value: role.id, label: role.name }))}
        onChange={(next) => { setError(""); setSelected(next); }} />
    </Field>
    {!allowed && <InlineNotice type="warning">{t("UPLtlA")}</InlineNotice>}
    {!channel && <Text role="alert">{t("F8FvUy")}</Text>}
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
  </div></Modal>;
}
