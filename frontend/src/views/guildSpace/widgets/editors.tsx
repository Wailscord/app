import { useState } from "react";
import { Button, Checkbox, Modal, Text, TextArea, TextInput } from "@/components/common";
import { t } from "@/i18n";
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
      <TextInput label={t("gnwWrx")} value={title} onChange={(value) => { setError(""); setTitle(value); }} maxLength={100} helperText={`${title.length}/100`} />
      <div className="hubImagePicker"><label className="button secondary small">{t("MsUY/S")}<input type="file" accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif" disabled={loading} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} /></label>
        {preview && <><Button variant="critical-secondary" size="small" onClick={() => { setError(""); setImage(null); }}>{t("N86XcP")}</Button><img src={preview} alt="" /></>}
      </div>
      <TextArea label={t("COGMNC")} value={text} onChange={(value) => { setError(""); setText(value); }} rows={3} maxLength={500} helperText={`${text.length}/500`} />
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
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

export function WhiteboardEditor({ guildId, channelId, onClose }: { guildId: string; channelId?: string; onClose: () => void }) {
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
  return <Modal title={t("XXLbfv")} onClose={onClose} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={onClose}>{t("ETE/oC")}</Button><Button disabled={!allowed || saving} submitting={saving} onClick={() => void save()}>{t("R3BPH+")}</Button>
  </>}><div className="hubWidgetForm">
    <Text>{t("XrpYIG")}</Text><Text color="text-subtle">{t("pp6WeD")}</Text>
    <div role="group" aria-label={t("XXLbfv")} className="hubRoleOptions">{roles.map((role) => <Checkbox key={role.id} checked={value.includes(role.id)} disabled={!allowed || saving} onChange={(checked) => { setError(""); setSelected(checked ? [...value, role.id] : value.filter((id) => id !== role.id)); }}>{role.name}</Checkbox>)}</div>
    {!allowed && <Text>{t("UPLtlA")}</Text>}
    {!channel && <Text role="alert">{t("F8FvUy")}</Text>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div></Modal>;
}
