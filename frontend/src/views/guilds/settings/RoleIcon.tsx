import { useEffect, useRef, useState } from "react";
import { Button, FormItem, Modal, Spinner, TabBar, Text, Tooltip } from "@/components/common";
import type { RoleIconChange } from "@/discord/roleIcons";
import { t, type MessageKey } from "@/i18n";
import { BoostGemIcon, CircleErrorIcon, ImagePlusIcon } from "@/icons";
import { getGuild } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { ELEVATED } from "@/utils/permissions";
import { EmojiPicker, type PickedEmoji } from "@/views/expression/EmojiPicker";
import { openPerkUpsell } from "./PerkUpsell";
import { readRoleImage, roleEmojiImage } from "./roleIconFile";
import "./roleIcon.css";

export function RolePromptNotice({ flags = 0, permissions }: { flags?: number; permissions: bigint }) {
  if (!(flags & 1)) return null;
  const elevated = (permissions & ELEVATED) !== 0n;
  return <div className="guildRolePrompt" role="status">
    <CircleErrorIcon size="xs" color={elevated ? "var(--icon-feedback-warning)" : "currentColor"} />
    <Text variant="body-sm/normal">{t(elevated ? "YRbgXz" : "mqeO2v")}</Text>
  </div>;
}

interface Selection {
  guildId: string;
  onChange(change: RoleIconChange): void;
}

function ImageUpload({ onFile }: { onFile(file: File): void }) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="guildRoleUpload">
    <div className="guildRoleUploadArt">
      <img src={assetURL("4c12db677c616b52.svg")} width={88} height={80} alt="" />
      <ImagePlusIcon size="custom" width={40} height={40} />
    </div>
    <Text variant="body-md/normal">{t("mz++Qq")}</Text>
    <input ref={input} hidden type="file" accept=".jpg,.jpeg,.png" onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onFile(file);
    }} />
    <Button onClick={() => input.current?.click()}>{t("sdCQY4")}</Button>
  </div>;
}

function IconPicker({ guildId, onChange, onClose }: Selection & { onClose(): void }) {
  const [tab, setTab] = useState("upload");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load(source: File | string) {
    if (pending.current) return;
    const controller = pending.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      const icon = await (typeof source === "string" ? roleEmojiImage(guildId, source, controller.signal) : readRoleImage(source));
      if (controller.signal.aborted) return;
      onChange({ icon, unicode_emoji: null });
      onClose();
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error && !(e instanceof DOMException) ? e.message : t("+ITMYX"));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function select(emoji: PickedEmoji) {
    if (emoji.id) void load(emoji.id);
    else onChange({ icon: null, unicode_emoji: emoji.name });
  }
  return <Modal aria-label={t("B9grJw")} className="guildRoleIconPicker" onClosing={() => pending.current?.abort()} onClose={onClose}>
    <TabBar selected={tab} onSelect={(value) => { setTab(value); setError(""); }} aria-label={t("Utlwvi")}
      items={[{ id: "upload", label: t("royWSB"), disabled: busy }, { id: "emoji", label: t("/Ny2wZ"), disabled: busy }]} />
    {busy ? <Spinner type="spinningCircle" /> : tab === "upload" ? <ImageUpload onFile={(file) => void load(file)} /> :
      <EmojiPicker inTabWrapper relatedEmoji guildId={guildId} channelId={null} onSelect={select} onClose={() => { if (!pending.current) onClose(); }} />}
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}

interface IconProps extends Selection {
  src?: string;
  enabled: boolean;
  disabled: boolean;
  label?: MessageKey;
  description?: MessageKey;
}

export function RoleIconEditor({ guildId, src, enabled, disabled, onChange, label = "B9grJw", description = "I3YQeV" }: IconProps) {
  const [open, setOpen] = useState(false);
  if (open && (!enabled || disabled)) setOpen(false);
  function choose() {
    if (enabled) return setOpen(true);
    const guild = getGuild(guildId);
    if (guild) openPerkUpsell(guild, "role");
  }
  const title = <>{t(label)}{!enabled && <Tooltip text={t("WDnwGl")}>
    <button className="guildRoleIconLevel wc-focus-ring" type="button" aria-label={t("34GpBc")} disabled={disabled} onClick={choose}>
      <BoostGemIcon size="xs" />2
    </button>
  </Tooltip>}</>;
  return <FormItem title={title} description={t(description)}>
    <div className="guildRoleIconActions">
      <div className="guildRoleIconPreview">{src ? <img src={src} width={32} height={32} alt={t("B9grJw")} /> : <ImagePlusIcon size="md" />}</div>
      <Button disabled={disabled} onClick={choose}>{t("mD1oGB")}</Button>
      {src && enabled && <Button variant="critical-secondary" disabled={disabled} onClick={() => onChange({ icon: null, unicode_emoji: null })}>{t("uY+Nk/")}</Button>}
    </div>
    {open && <IconPicker guildId={guildId} onChange={onChange} onClose={() => setOpen(false)} />}
  </FormItem>;
}
