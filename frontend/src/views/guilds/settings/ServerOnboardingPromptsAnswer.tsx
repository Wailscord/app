import { useState } from "react";
import { Button, Field, Modal, Popout, Text, TextInput, useFieldIds, TextButton } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleErrorIcon, CircleXIcon, ReactionIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import { ANSWER_LENGTH, DESCRIPTION_LENGTH, answerError, assignableAnswerRole, elevatedAnswerPermissions,
  type ServerAnswer, type ServerPrompt } from "@/stores/actions/serverOnboardingPrompts";
import type { PromptChannels } from "@/stores/actions/serverOnboardingPromptsChannels";
import { getRole, useSortedRoles } from "@/stores/guild";
import { parsePermissions, Permissions } from "@/utils/permissions";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { permissionLabel } from "../permissionLabels";
import { AssignmentPicker, channelAssignment, roleAssignment } from "./AssignmentPicker";

interface AnswerProps {
  guild: Guild;
  channels: PromptChannels;
  prompts: ServerPrompt[];
  prompt: ServerPrompt;
  index: number;
  answer?: ServerAnswer;
  busy: boolean;
  close(): void;
  save(answer: ServerAnswer): void;
  remove(): void;
}

export function answerEmoji(guild: Guild, emoji: ServerAnswer["emoji"]) {
  if (emoji?.id) return guild.emojis.find((item) => item.id === emoji.id);
  if (emoji?.name && emojiImageURL(emoji.name)) return { id: null, name: emoji.name };
}

export default function ServerOnboardingPromptsAnswer({ guild, channels, prompts, prompt, answer, index, busy, close, save, remove }: AnswerProps) {
  const [title, setTitle] = useState(answer?.title ?? "");
  const [description, setDescription] = useState(answer?.description ?? "");
  const [emoji, setEmoji] = useState(answer?.emoji);
  const [assigned, setAssigned] = useState(answer?.channel_ids ?? []);
  const [roles, setRoles] = useState(answer?.role_ids ?? []);
  const [attempted, setAttempted] = useState(false);
  const selectionIds = useFieldIds(), emojiIds = useFieldIds();
  const sortedRoles = useSortedRoles(guild.id);
  const draft: ServerAnswer = { id: answer?.id ?? "", title, description, channel_ids: assigned, role_ids: roles, emoji };
  const validation = answerError(guild, channels, prompts, prompt, draft);
  const selectedEmoji = answerEmoji(guild, emoji);
  const dangerous = roles.map((id) => getRole(guild.id, id)).find((role) => role &&
    elevatedAnswerPermissions.some((name) => parsePermissions(role.permissions) & Permissions[name]));
  const channelOptions = [];
  for (const channel of channels.visible.values()) {
    if (!channels.answers.has(channel.id) && !assigned.includes(channel.id)) continue;
    if (channel.parent_id && assigned.includes(channel.parent_id) && !assigned.includes(channel.id)) continue;
    channelOptions.push(channelAssignment(channel, guild));
  }
  const roleOptions = sortedRoles.filter((role) => roles.includes(role.id) || assignableAnswerRole(guild, role)).map(roleAssignment);
  function submit() {
    setAttempted(true);
    if (busy || !title.trim() || validation) return;
    save({ ...draft, id: answer?.id ?? String(Date.now()), role_ids: roles.toSorted(), channel_ids: assigned.toSorted() });
    close();
  }
  return <Modal title={t("yjS3zs", { index: index + 1 })} subtitle={prompt.title || t("vY91C9")} onClose={close} dismissable={!busy}
    footerInput={<TextButton variant="critical" disabled={busy} onClick={() => { if (answer) remove(); close(); }}>{t("N86XcP")}</TextButton>} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button disabled={busy} onClick={submit}>{t("R3BPH+")}</Button>
    </>}>
    <div className="obPromptForm">
      <div className="obPromptStack">
        <TextInput autoFocus required label={t("VWdcBp")} placeholder={t("EHe6gZ")} value={title} onChange={setTitle}
          disabled={busy} maxLength={ANSWER_LENGTH} error={attempted && !title.trim() ? t("p3PKzA") : undefined} />
        <TextInput aria-label={t("mIjgJK")} placeholder={t("mIjgJK")} value={description} onChange={setDescription} disabled={busy} maxLength={DESCRIPTION_LENGTH} />
      </div>
      <hr />
      <Field ids={selectionIds} label={t("TtIbPA")} error={attempted ? validation : undefined}>
        <div className="obPromptStack" id={selectionIds.controlId} role="group" aria-labelledby={selectionIds.labelId}>
          <AssignmentPicker selected={assigned} options={channelOptions} change={setAssigned} placeholder={t("vephiL")} hint={t("SoT6we")} busy={busy} />
          <AssignmentPicker selected={roles} options={roleOptions} change={setRoles} placeholder={t("aFO1I6")} hint={t("Mbvpv8")} busy={busy} />
          {dangerous && <Text variant="body-sm/normal" className="obPromptNotice">
            <CircleErrorIcon size="xs" color="var(--status-warning)" />
            {tx("5zPJEZ", { permissions: elevatedAnswerPermissions.filter((name) => parsePermissions(dangerous.permissions) & Permissions[name]).map(permissionLabel).join(", ") })}
          </Text>}
        </div>
      </Field>
      <hr />
      <Field ids={emojiIds} label={t("4ahTBl")} description={t("Iv9RGg")} error={!selectedEmoji && (emoji?.id || emoji?.name) ? t("61wfmh") : undefined}>
        <div className="obPromptEmoji">
          <Popout position="bottom" renderPopout={({ closePopout }) => <EmojiPicker guildId={guild.id} channelId={null} relatedEmoji
            onClose={closePopout} onSelect={(picked) => { if (!busy) setEmoji(picked.id ? picked : { name: picked.name }); }} />}>
            <button type="button" id={emojiIds.controlId} disabled={busy} aria-label={t("4ahTBl")}>
              {selectedEmoji ? <AccessoryEmoji emoji={selectedEmoji} size={24} /> : <ReactionIcon size="md" />}
            </button>
          </Popout>
          {(emoji?.id || emoji?.name) && <button type="button" className="obPromptEmojiRemove" disabled={busy}
            aria-label={t("IhMxgu")} onClick={() => setEmoji(undefined)}><CircleXIcon size="xs" /></button>}
        </div>
      </Field>
    </div>
  </Modal>;
}
