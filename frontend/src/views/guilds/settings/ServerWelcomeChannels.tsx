import { useRef, useState } from "react";
import { Button, ConfirmModal, ContextMenu, MenuGroup, MenuItem, Text, cx, type MenuPosition } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, TextIcon, TrashIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import { recommendedChannel, welcomeChannel } from "@/stores/actions/serverWelcome";
import { isThread, isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { canManageServerWelcome, type WelcomeChannel } from "@/stores/serverWelcome";
import { emojiURL } from "@/utils/cdn";
import { channelTypeIcon } from "../ChannelIcon";

export function WelcomeWarning({ size = 14 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="currentColor">
    <path fillRule="evenodd" d="M2 0h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2Zm4 3v5h2V3Zm0 6v2h2V9Z" />
  </svg>;
}

interface ChoiceProps {
  guild: Guild;
  item: WelcomeChannel;
  onPick?: (id: string) => void;
}

export function WelcomeChoice({ guild, item, onPick }: ChoiceProps) {
  const channel = useAccess(() => (onPick ? welcomeChannel : recommendedChannel)(guild.id, item.channel_id));
  if (onPick && !channel) return null;
  const Icon = channel ? channelTypeIcon(channel, guild) : TextIcon;
  const custom = item.emoji_id ? guild.emojis?.find((emoji) => emoji.id === item.emoji_id) : undefined;
  const image = custom?.id ? emojiURL(custom.id, !!custom.animated, 24) : item.emoji_name ? emojiImageURL(item.emoji_name) : null;
  const content = <>
    {!channel ? <WelcomeWarning size={24} /> : image ? <img draggable={false} src={image} alt="" width={24} height={24} /> :
      <Icon size="md" color="var(--channel-icon)" />}
    <span className="serverWelcomeChannelText">
      <Text tag="span" variant={onPick ? "body-md/normal" : "body-md/semibold"} color={onPick ? "interactive-text-active" : "text-strong"}>{item.description}</Text>
      <Text tag="span" variant="body-xs/normal" color={channel ? "text-default" : "inherit"}>
        <Icon size="xxs" color="currentColor" />{channel ? channel.name : t("zFuCsF")}
      </Text>
    </span>
  </>;
  if (!onPick) return content;
  return <button type="button" className="serverWelcomeOption" onClick={() => {
    if (canManageServerWelcome(guild.id) && welcomeChannel(guild.id, item.channel_id)) onPick(item.channel_id);
  }}>{content}<ChevronSmallRightIcon size="sm" /></button>;
}

function RemoveRecommendation({ guild, item, onRemove, onClose }: ChoiceProps & { onRemove: () => void; onClose: () => void }) {
  const channel = useAccess(() => welcomeChannel(guild.id, item.channel_id));
  let channelName = channel?.name;
  if (channel && channelName) {
    if (isThread(channel)) channelName = `"${channelName}"`;
    else if (!isVoiceChannel(channel)) channelName = `#${channelName}`;
  }
  return <ConfirmModal title={t("S2eoq8")} variant="danger" confirmText={t("N86XcP")} cancelText={t("ETE/oC")} onConfirm={onRemove} onClose={onClose}>
    {channelName ? tx("1KT3Fp", { channelName }) : t("VOPUVy")}
  </ConfirmModal>;
}

function reordered(items: readonly WelcomeChannel[], from: number, to: number) {
  if (from === to) return items;
  const result = items.slice();
  result.splice(from, 1);
  result.splice(to, 0, items[from]);
  return result;
}

interface ChannelsProps {
  guild: Guild;
  items: readonly WelcomeChannel[];
  disabled: boolean;
  onChange: (items: readonly WelcomeChannel[]) => void;
}

export function WelcomeChannels({ guild, items, disabled, onChange }: ChannelsProps) {
  const [menu, setMenu] = useState<MenuPosition & { index: number; items: typeof items }>();
  const [remove, setRemove] = useState<WelcomeChannel>();
  const dragging = useRef<{ from: number; items: typeof items } | null>(null);
  const [target, setTarget] = useState<{ index: number; shown: typeof items; items: typeof items }>();
  const hover = target?.items === items ? target.index : undefined;
  const shown = target?.items === items ? target.shown : items;
  function finish(to = hover) {
    const drag = dragging.current;
    dragging.current = null;
    setTarget(undefined);
    if (!disabled && drag?.items === items && to != null && drag.from !== to) {
      onChange(to === hover ? shown : reordered(items, drag.from, to));
    }
  }
  return <>
    {shown.map((item, index) => <div key={index} data-dnd-name={item.description} className={cx("serverWelcomeChannel", index === hover && "dragging")}
      draggable={!disabled} onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", item.description);
        dragging.current = { from: index, items };
      }} onDragOver={(event) => {
        if (dragging.current?.items !== items) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (hover !== index) setTarget({ index, shown: reordered(items, dragging.current.from, index), items });
      }} onDrop={(event) => { event.preventDefault(); finish(index); }} onDragEnd={() => finish()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!disabled) setMenu({ x: event.clientX, y: event.clientY, index, items });
      }}>
      <WelcomeChoice guild={guild} item={item} />
      <Button variant="icon-only" disabled={disabled} icon={TrashIcon} aria-label={t("JYBc3K")} onClick={() => setRemove(item)} />
    </div>)}
    {menu?.items === items && <ContextMenu position={menu} aria-label={t("ogxXGq")} onClose={() => setMenu(undefined)}>
      <MenuGroup>
        <MenuItem id="move-up" label={t("4UBqwA")} disabled={disabled || menu.index === 0} action={() => onChange(reordered(items, menu.index, menu.index - 1))} />
        <MenuItem id="move-down" label={t("b73Gwa")} disabled={disabled || menu.index === items.length - 1} action={() => onChange(reordered(items, menu.index, menu.index + 1))} />
      </MenuGroup>
      <MenuGroup><MenuItem id="delete" color="danger" disabled={disabled} label={t("JYBc3K")} action={() => setRemove(items[menu.index])} /></MenuGroup>
    </ContextMenu>}
    {remove && items.includes(remove) && <RemoveRecommendation guild={guild} item={remove} onClose={() => setRemove(undefined)}
      onRemove={() => onChange(items.toSpliced(items.indexOf(remove), 1))} />}
  </>;
}
