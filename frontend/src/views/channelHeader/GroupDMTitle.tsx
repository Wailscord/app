import { useId, useState } from "react";
import { Button, Clickable, ConfirmModal, Modal, Text, TextInput, Tooltip, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { CameraIcon, GroupIcon, PencilIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { getUser } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { updateGroupDM } from "@/stores/actions/people";
import { channelIconURL, privateChannelName } from "@/utils";
import { CallVerifiedShield } from "@/views/audio/VoiceVerification";
import { ChannelContextMenu } from "@/views/menus";
import { openAlert } from "@/views/menus/alert";
import { Countdown } from "@/views/profile/moderation";
import { ImageSelector } from "@/views/settings/ProfileImagePicker";

export function EditGroupModal({ channel, fallback, onClose }: { channel: Channel; fallback: string; onClose: () => void }) {
  const formId = useId();
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState<string>();
  const [icon, setIcon] = useState<string | null>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const nameChanged = name !== undefined && name.trim() !== (channel.name ?? "");
  const iconChanged = icon !== undefined && icon !== (channel.icon ?? null);
  const hasIcon = icon === undefined ? channel.icon != null : icon != null;
  const preview = icon === null ? channelIconURL({ id: channel.id }) : icon ?? channelIconURL(channel);

  async function save() {
    if (saving || (!nameChanged && !iconChanged)) return;
    setError("");
    setSaving(true);
    try {
      await updateGroupDM(channel.id, {
        ...(nameChanged && { name: name.trim() || null }),
        ...(iconChanged && { icon }),
      });
      onClose();
    } catch (err) {
      const wait = err instanceof DiscordAPIError && Number(err.body.retry_after);
      if (wait) openAlert({ title: t("Whhv4w"), body: tx("VIJkAy", { duration: <Countdown deadline={Date.now() + wait * 1000} /> }) });
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (nameChanged || iconChanged) setLeaving(true);
    else onClose();
  }

  if (leaving) return <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} cancelText={t("DmDzZB")} onConfirm={onClose}
    onClose={() => setLeaving(false)}>{t("DRi46S")}</ConfirmModal>;
  return <Modal title={t("5Q9+/L")} size="small" onClose={close} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
    <Button type="submit" form={formId} submitting={saving} disabled={saving || (!nameChanged && !iconChanged)}>{t("XYBEaV")}</Button>
  </>}>
    <form id={formId} className="groupEditForm" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="groupIconActions">
        <button type="button" className="groupIconPreview wc-focus-ring" disabled={saving} onClick={() => setPicking(true)} aria-label={t("0qPSMV")}>
          <img src={preview} alt="" /><CameraIcon size="xs" />
        </button>
        <Button size="small" variant="secondary" disabled={saving} onClick={() => setPicking(true)}>{t(hasIcon ? "G44Xml" : "2YKkdd")}</Button>
        {hasIcon && <Button size="small" variant="link" disabled={saving} onClick={() => { setIcon(null); setError(""); }}>{t("x8AlTm")}</Button>}
      </div>
      <TextInput autoFocus label={t("x2LrZh")} placeholder={fallback} maxLength={100} disabled={saving} value={name ?? channel.name ?? ""} onChange={setName} />
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </form>
    {picking && <ImageSelector group field="avatar" canAnimate onChange={(data) => { setIcon(data); setError(""); }} close={() => setPicking(false)} />}
  </Modal>;
}

export function GroupDMTitle({ channel }: { channel: Channel }) {
  const [editing, setEditing] = useState(false);
  const recipients = channel.recipients ?? channel.recipient_ids?.flatMap((id) => getUser(id) ?? []) ?? [];
  const fallback = privateChannelName({ id: channel.id, type: channel.type }, recipients);
  return <div className="children">
    <h1 className="title groupTitle body-md/medium" onContextMenu={(event) => openContextMenu(event, (close) => <ChannelContextMenu channel={channel} onClose={close} />)}>
      <Tooltip text={t("pPwcQa")} position="bottom" shouldShow={!editing}>
        <Clickable className="groupEdit" aria-label={t("pPwcQa")} aria-haspopup="dialog" onClick={() => setEditing(true)}>
          {channel.icon == null ? <GroupIcon size="refresh_sm" className="icon" /> : <img width={20} height={20} src={channelIconURL(channel, 20)} alt="" />}
          <span className="groupEditName">{channel.name || fallback}</span>
          <PencilIcon size="xs" className="groupPencil" />
        </Clickable>
      </Tooltip>
    </h1>
    <CallVerifiedShield channelId={channel.id} />
    {editing && <EditGroupModal channel={channel} fallback={fallback} onClose={() => setEditing(false)} />}
  </div>;
}
