import { useRef, type ComponentType } from "react";
import { Button, ContextMenu, Popout, Tooltip, type MenuEntry } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import { showToast } from "@/extensions/registry";
import { AnalyticsIcon, ClockIcon, FiltersHorizontalIcon, LettersIcon, ListBulletsIcon, PlusLargeIcon, ReactionIcon, SparklesIcon, StickerIcon, type IconProps } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { setting, useUserSetting } from "@/stores";
import { updateUserSettings } from "@/stores/actions";
import { EMOJI_MIME_TYPES, emojiSlots } from "@/stores/actions/guildEmoji";
import { getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { getGuild } from "@/stores/guild";
import { StickerDialog, useStickerAccess } from "@/views/guilds/settings/StickerDialog";
import { openModal } from "@/views/menus/shared";
import { DIVERSITY_SURROGATES, toneIndex } from "./emojiData";
import { openEmojiStudio } from "./EmojiStudio";
import { setPickerPrefs, SORT_ORDERS, usePickerPrefs, type SortOrder } from "./pickerRedesign";

export const TONE_NAMES: MessageKey[] = ["bGN1ow", "BVK5b/", "xJWOK8", "MB+T5g", "MODud2", "0uzqsc"];

const SORTS: Record<SortOrder, { label: MessageKey; icon: ComponentType<IconProps> }> = {
  default: { label: "bBvAEH", icon: ListBulletsIcon },
  newest: { label: "L7XfA6", icon: SparklesIcon },
  frequent: { label: "rt73eS", icon: AnalyticsIcon },
  recent: { label: "+ARzoH", icon: ClockIcon },
  alphabetical: { label: "LzorWu", icon: LettersIcon },
};

export function toneImage(tone: number, base = "\u{1F44F}") {
  return emojiImageURL(`${base}${DIVERSITY_SURROGATES[tone]}`);
}

export function saveTone(index: number) {
  updateUserSettings({ textAndImages: { diversitySurrogate: DIVERSITY_SURROGATES[index] } }).catch((err: unknown) => console.error("[emoji] tone update failed", err));
}

export function useTone() {
  return useUserSetting(() => toneIndex(String(setting("textAndImages", "diversitySurrogate") ?? "")));
}

function toneIcon(tone: number) {
  return <WindowImage className="pickerToneIcon" src={toneImage(tone, "\u{1F44B}")} alt="" />;
}

export function PickerOptions({ sort, tones }: { sort: boolean; tones: boolean }) {
  const order = usePickerPrefs((state) => state.sort);
  const tone = useTone();
  const label = t("+1H47t");
  const items: MenuEntry[] = [];
  if (sort) items.push({ type: "group", label: t("LxVjvJ"), items: SORT_ORDERS.map((id) => ({
    type: "radio", id: `sort-by-${id}`, label: t(SORTS[id].label), iconLeft: SORTS[id].icon, checked: id === order, action: () => setPickerPrefs({ sort: id }),
  })) });
  if (tones) items.push({ type: "group", items: [{ type: "item", id: "skin-tone", label: t("Qaxl2i"), icon: toneIcon(tone),
    children: TONE_NAMES.map((name, index) => ({
      type: "radio", id: `skin-tone-${index}`, label: <span className="hiddenVisually">{t(name)}</span>, iconLeft: toneIcon(index), checked: index === tone, action: () => saveTone(index),
    })) }] });
  return <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={label} onClose={closePopout} items={items} />}>
    <Button className="pickerAction" variant="icon-only" size="small" icon={FiltersHorizontalIcon} aria-label={label} aria-haspopup="menu" />
  </Popout>;
}

function useEmojiUpload(guildId: string | null | undefined, close: () => void) {
  const input = useRef<HTMLInputElement>(null);
  return {
    pick: () => input.current?.click(),
    input: <input ref={input} hidden type="file" accept={EMOJI_MIME_TYPES.join(",")} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      close();
      openEmojiStudio(file, guildId).catch(() => showToast(t("+ITMYX"), { kind: "error" }));
    }} />,
  };
}

interface AddProps {
  guildId: string | null | undefined;
  close(): void;
}

export function AddEmojiButton({ guildId, close, compact }: AddProps & { compact?: boolean }) {
  const { pick, input } = useEmojiUpload(guildId, close);
  const label = t("iMJO37");
  return <>
    {compact ? <Tooltip text={label} labelChild={false}><Button className="pickerAction" variant="icon-only" size="small" icon={PlusLargeIcon} aria-label={label} onClick={pick} /></Tooltip> :
      <Button variant="secondary" onClick={pick}>{label}</Button>}
    {input}
  </>;
}

function hasEmojiSlots(guildId: string) {
  const guild = getGuild(guildId);
  if (!guild) return false;
  const own = guild.emojis.filter((emoji) => !emoji.managed);
  const animated = own.filter((emoji) => emoji.animated).length;
  return Math.min(animated, own.length - animated) < emojiSlots(guild);
}

function AddMenu({ guildId, close }: { guildId: string; close(): void }) {
  const { pick, input } = useEmojiUpload(guildId, close);
  const label = t("OYkgVk");
  function items(): MenuEntry[] {
    const access = getGuildStickerAccess(guildId);
    const emoji = hasEmojiSlots(guildId), sticker = access?.canUpload === true;
    return [
      { type: "item", id: "add-emoji", label: t("iMJO37"), iconLeft: ReactionIcon, subtext: emoji ? undefined : t("PwbnCt"), disabled: !emoji, action: pick },
      { type: "item", id: "add-sticker", label: t("+nEuqr"), iconLeft: StickerIcon, subtext: sticker ? undefined : t("PwbnCt"), disabled: !sticker, action: () => {
        if (!access) return;
        close();
        openModal((done) => <StickerDialog guildId={guildId} accountId={access.accountId} close={done} />);
      } },
    ];
  }
  return <>
    <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={label} onClose={closePopout} items={items()} />}>
      <Button className="pickerAction" variant="icon-only" size="small" icon={PlusLargeIcon} aria-label={label} aria-haspopup="menu" />
    </Popout>
    {input}
  </>;
}

export function AddExpression({ guildId, close }: { guildId: string; close(): void }) {
  const { guild, access } = useStickerAccess(guildId);
  return guild && access ? <AddMenu guildId={guildId} close={close} /> : <AddEmojiButton compact guildId={guildId} close={close} />;
}
