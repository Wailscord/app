import { useState } from "react";
import { Button, Checkbox, ConfirmModal, Modal, Text, TextButton } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { t, tx } from "@/i18n";
import { TrashIcon } from "@/icons";
import { subscriberEmojis } from "@/stores/actions/serverCreatorEmoji";
import { SUBSCRIBER_EMOJI_LIMIT } from "@/stores/actions/serverCreatorEmojiPolicy";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { ControlField } from "./fields";
import type { TierFields } from "./ServerCreatorTiersFields";
import { AddRow } from "./TierRows";

type Custom = Emoji & { id: string };

function EmojiDialog({ emojis, active, disabled, manage, add, close }: {
  emojis: Custom[]; active: number; disabled: boolean; manage?(): void; add(emojis: Custom[]): void; close(): void;
}) {
  const [selected, setSelected] = useState(() => new Set<string>());
  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }
  return <Modal title={t("xC6tUv")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={disabled || !selected.size || selected.size + active > SUBSCRIBER_EMOJI_LIMIT}
      onClick={() => add(emojis.filter((emoji) => selected.has(emoji.id)))}>{t("pX74jh", { totalEmoji: selected.size })}</Button>
  </>}><div className="creatorTierStack">
    <Text variant="body-md/normal">{tx("OnK+C1", { $link: (children, key) => <TextButton key={key} textVariant="body-md/normal"
      onClick={manage} disabled={disabled || !manage}>{children}</TextButton> })}</Text>
    {emojis.length > 0 && <div className="creatorTierRows">{emojis.map((emoji) => <Checkbox key={emoji.id} className="creatorTierPick" checked={selected.has(emoji.id)} disabled={disabled}
      onChange={() => toggle(emoji.id)}><AccessoryEmoji emoji={emoji} size={24} /><span className="creatorTierAlias">{emoji.name}</span></Checkbox>)}</div>}
  </div></Modal>;
}

export function TierEmoji({ panel: { guild, manageEmoji }, draft, disabled, change }: TierFields) {
  const roleId = draft.listing?.role_id;
  const emojis = subscriberEmojis(guild);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Custom>();
  const inTier = (emoji: Custom) => draft.emojiChanges.get(emoji.id)?.add ?? (!!roleId && emoji.roles?.includes(roleId));
  const active = emojis.filter(inTier);
  function toggle(items: Custom[], add: boolean) {
    if (disabled) return;
    const changes = new Map(draft.emojiChanges);
    for (const emoji of items) {
      if (changes.has(emoji.id)) changes.delete(emoji.id);
      else changes.set(emoji.id, { emoji, add });
    }
    change({ emojiChanges: changes });
    setAdding(false);
  }
  const manage = manageEmoji && (() => { setAdding(false); manageEmoji(); });
  return <ControlField label={t("D0qeO+")} description={t("zuwely", { premiumEmojiMaximum: SUBSCRIBER_EMOJI_LIMIT })} disabled={disabled}
    helperText={manage && tx("sEkgBk", { $link: (children, key) => <TextButton key={key} textVariant="body-sm/normal" disabled={disabled} onClick={manage}>{children}</TextButton> })}>
    <div className="creatorTierGroup">
      {active.length > 0 && <div className="creatorTierRows">{active.map((item) => <div key={item.id} className="creatorTierBenefit" data-disabled={disabled}>
        <div className="creatorTierMark"><AccessoryEmoji emoji={item} size={24} /></div>
        <Text className="creatorTierText creatorTierAlias" variant="body-md/medium" color="text-strong">{item.name}</Text>
        <Button className="creatorTierRemove" variant="icon-only" icon={TrashIcon} aria-label={t("dVS92c")} disabled={disabled} onClick={() => {
          if (item.roles?.length === 1 && item.roles[0] === roleId) setDeleting(item);
          else toggle([item], false);
        }} /></div>)}</div>}
      <AddRow disabled={disabled || active.length >= SUBSCRIBER_EMOJI_LIMIT} onClick={() => setAdding(true)}>{t("ouOOVy")}</AddRow>
    </div>
    {deleting && !disabled && <ConfirmModal title={t("u/2TkU")} confirmText={t("dO8DLI")} cancelText={t("ETE/oC")} variant="danger" onClose={() => setDeleting(undefined)}
      onConfirm={() => toggle([deleting], false)}>{t("9sgGbL")}</ConfirmModal>}
    {adding && <EmojiDialog emojis={emojis.filter((emoji) => !inTier(emoji))} active={active.length} disabled={disabled} manage={manage}
      add={(items) => toggle(items, true)} close={() => setAdding(false)} />}
  </ControlField>;
}
