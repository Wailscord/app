import { useLayoutEffect, useRef, useState } from "react";
import { Button, ContextMenu, Heading, MenuPositionContext, Text, type MenuEntry, type MenuPosition } from "@/components/common";
import type { MainActivityResourceMenu } from "@/discord/mainActivity";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { IdIcon, ImageIcon, LinkIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getChannel, isDeveloperMode, useUserSetting } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { channelLink } from "@/stores/channelLinks";
import { canSendMessages } from "@/stores/guildVerification";
import { clipboardPNG } from "@/utils/clipboardPNG";
import { linkMenuItems, MessageContextMenu } from "@/views/chat/MessageContextMenu";
import { hasComposer, insertComposerText } from "@/views/composer/store";
import { copyText } from "@/views/menus/shared";
import { UserContextMenu } from "@/views/profile/UserContextMenu";
import { AppChannelAnchor } from "./AppChannelAnchor";
import { AppChannelReview, useViewerReview, type ViewerProps } from "./AppChannelDialog";
import { useAppMenuTarget, type AppMenuTarget } from "./appMenuTarget";

interface Props extends ViewerProps {
  owner: string;
  guildId: string;
  channelId: string;
  menu: MainActivityResourceMenu;
  save(): Promise<boolean>;
  check(): void;
}

function ChannelActions({ channel, channelId, onClose }: Pick<Props, "channelId" | "onClose"> & { channel: Channel }) {
  const developer = useUserSetting(isDeveloperMode);
  const mention = useAccess(() => {
    const source = getChannel(channelId);
    return source && hasComposer(channelId) && canSendMessages(source);
  });
  const items: MenuEntry[] = [];
  if (mention) items.push({ type: "item", id: "mention", label: t("P8tvKG"), action: () => {
    const source = getChannel(channelId);
    if (source && canSendMessages(source)) insertComposerText({ channelId, plainText: `#${channel.name}`, rawText: `<#${channel.id}>` });
  } }, { type: "separator" });
  items.push({ type: "item", id: "channel-copy-link", label: t("WqhZss"), icon: LinkIcon, action: () => {
    const link = channelLink(channel.id, channel.guild_id ?? null);
    if (link) copyText(link);
  } });
  if (developer) items.push({ type: "item", id: "copy-channel-id", label: t("gFHI3k"), icon: IdIcon, action: () => copyText(channel.id) });
  return <ContextMenu items={items} aria-label={t("feGACE")} onClose={onClose} />;
}

function ImageActions({ url, save, check, onClose }: Pick<Props, "save" | "check" | "onClose"> & { url: string }) {
  const developer = useUserSetting(isDeveloperMode);
  const [busy, setBusy] = useState(false);
  const path = new URL(url).pathname;
  async function imageAction(copy: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      check();
      if (copy) {
        const source = proxied(url);
        if (!source) throw new Error("Image unavailable");
        const image = new Image();
        image.src = source;
        await navigator.clipboard.write([new ClipboardItem({ "image/png": clipboardPNG(image, check) })]);
      } else if (!await save()) return;
      showToast(t(copy ? "bhUpvC" : "cqpdJW"), { kind: "success" });
    } catch {
      showToast(t(copy ? "PTPbjx" : "8Ve/S0"), { kind: "error" });
    } finally { onClose(); }
  }
  const images: MenuEntry[] = [];
  if (/\.(png|jpe?g|jfif|webp|avif)$/i.test(path) && typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function" && typeof OffscreenCanvas !== "undefined") {
    images.push({ type: "item", id: "copy-image", label: t("tvUqWn"), icon: ImageIcon, disabled: busy, keepOpen: true, action: () => void imageAction(true) });
  }
  if (/\.(png|jpe?g|jfif|webp|gif)$/i.test(path)) {
    images.push({ type: "item", id: "save-image", label: t("PeXhgO"), icon: ImageIcon, disabled: busy, keepOpen: true, action: () => void imageAction(false) });
  }
  const links = linkMenuItems(url, developer);
  const empty = !images.length && !links.length;
  useLayoutEffect(() => { if (empty) onClose(); }, [empty, onClose]);
  return empty ? null : <ContextMenu items={[{ type: "group", items: images }, { type: "group", items: busy ? [] : links }]}
    aria-label={t("Zow2V5")} onClose={onClose} />;
}

function ResourceActions({ target, guildId, channelId, check, save, onClose }: Pick<Props, "guildId" | "channelId" | "check" | "save" | "onClose"> & { target: AppMenuTarget }) {
  switch (target.type) {
    case "channel": return <ChannelActions channel={target.value} channelId={channelId} onClose={onClose} />;
    case "user": return <UserContextMenu user={target.value} guildId={guildId} channelId={channelId} onClose={onClose} />;
    case "message": return <MessageContextMenu message={target.value} channelId={target.channel.id} selection="" onClose={onClose} />;
    case "image": return <ImageActions url={target.value} check={check} save={save} onClose={onClose} />;
  }
}

function PositionedMenu({ target, open, onClose, ...props }: Omit<Props, "onOpen"> & { target: AppMenuTarget; open(): void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<MenuPosition>();
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node?.parentElement) return;
    const update = () => {
      const { x, y } = node.getBoundingClientRect();
      setPosition((previous) => previous?.x === x && previous.y === y ? previous : { x, y });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node.parentElement);
    function visibility() { if (document.hidden) onClose(); }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("resize", update);
      observer.disconnect();
    };
  }, [onClose]);
  useLayoutEffect(() => { if (position) open(); }, [position, open]);
  return <>
    <AppChannelAnchor point={props.menu} ref={anchor} />
    {position && <MenuPositionContext.Provider value={position}>
      <ResourceActions {...props} target={target} onClose={onClose} />
    </MenuPositionContext.Provider>}
  </>;
}

function describe(target: AppMenuTarget) {
  switch (target.type) {
    case "channel": return <><bdi>#{target.value.name}</bdi> · {target.value.id}</>;
    case "user": return <><bdi>@{target.value.username}</bdi> · {target.value.id}</>;
    case "message": return <><bdi>#{target.channel.name}</bdi> · <bdi>@{target.value.author.username}</bdi> · {target.value.id}</>;
    case "image": {
      const url = new URL(target.value);
      return url.host + url.pathname;
    }
  }
}

const headings = { user: "liqwPJ", channel: "feGACE", message: "ChPNkN", image: "Zow2V5" } as const;

export function AppChannelResourceMenu(props: Props) {
  const { app, guildId, menu, answering } = props;
  const target = useAppMenuTarget(app, props.owner, guildId, menu);
  const [reviewed, setReviewed] = useState<AppMenuTarget>();
  const { close, open, hidden } = useViewerReview(props, !!reviewed && reviewed.value !== target?.value);
  if (hidden) return null;
  if (reviewed && target) return <PositionedMenu {...props} target={target} open={open} onClose={close} />;
  return <AppChannelReview app={app} answering={answering} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!target} onClick={() => { if (!document.hidden) setReviewed(target); }}>{t("hd0b7t")}</Button>
  </>}>
    <Heading variant="heading-md/semibold">{t(headings[menu.type])}</Heading>
    <Text className="appChannelDialogBody"><bdi>{target ? describe(target) : t("Yrz9rv")}</bdi></Text>
    <Text className="appChannelDialogBody" color="text-subtle">The app will know if you open this menu. Your choice stays private.</Text>
  </AppChannelReview>;
}
