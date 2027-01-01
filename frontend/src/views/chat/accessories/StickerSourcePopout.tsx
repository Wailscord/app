import { useLayoutEffect, useRef, useState } from "react";
import { Button, Popout, Spinner, Text, Tooltip, useFocusLock, type PopoutProps } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { StickerItem } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon } from "@/icons";
import { getChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { getMessage } from "@/stores/message";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { animateStickers, useUserSetting } from "@/stores/userSettings";
import { messageStickers } from "@/utils/stickers";
import { StickerImage } from "@/views/expression/StickerImage";
import { joinDiscoveredServer } from "@/views/guilds/visitDiscoveredServer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { currentEmojiPackScope, openStickerPack, useHasStickerPackTarget, type EmojiPackScope } from "../emojiPackTarget";
import { isHistoryMessage } from "../constants";
import { messageRestriction } from "../restrictions";
import { SourceGuildIdentity } from "../SourceGuildIdentity";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { lookupStickerSource, type StickerSource } from "./stickerSource";
import "../emojiSource.css";
import "./stickerSource.css";

interface Trigger {
  scope: EmojiPackScope;
  messageId: string;
  sticker: StickerItem;
}

function current({ scope, messageId, sticker }: Trigger) {
  if (!currentEmojiPackScope(scope) || !canReadHistory(getChannel(scope.channelId))) return false;
  const message = getMessage(scope.channelId, messageId);
  return !!message && isHistoryMessage(message) && !message.message_snapshots?.length && !messageRestriction(message) &&
    !!messageStickers(message)?.some((item) => item.id === sticker.id);
}

export function StickerSourcePopout({ children, ...trigger }: Trigger & Pick<PopoutProps, "children">) {
  const { scope, messageId, sticker } = trigger;
  const [lookup, setLookup] = useState<{ scope: EmojiPackScope; source?: StickerSource | null }>();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => cancel.current?.(), [scope, messageId, sticker.id]);
  function close() {
    cancel.current?.();
    cancel.current = undefined;
    setLookup(undefined);
  }
  function open() {
    if (!current(trigger)) return;
    setLookup({ scope });
    const controller = new AbortController();
    const timeout = setTimeout(() => finish(null), 5000);
    cancel.current = () => { controller.abort(); clearTimeout(timeout); };
    function finish(source: StickerSource | null) {
      if (controller.signal.aborted) return;
      cancel.current?.();
      if (current(trigger)) setLookup({ scope, source });
      else close();
    }
    void lookupStickerSource(sticker.id, controller.signal, () => current(trigger)).then(finish, () => finish(null));
  }
  return <Popout position="right" shouldShow={lookup?.scope === scope} onRequestOpen={open} onRequestClose={close}
    renderPopout={({ closePopout }) => <StickerDetails {...trigger} source={lookup?.source} close={closePopout} />}>
    {children}
  </Popout>;
}

interface GuildCardProps {
  guild: Extract<StickerSource, { type: "guild" }>["guild"];
  joined: boolean;
  play: boolean;
  joinShown: boolean;
  close(): void;
}

function GuildCard({ guild, joined, play, joinShown, close }: GuildCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState<string>();
  return <section className="sourceGuild">
    <Text variant="body-sm/normal" color="text-subtle">{t(joined ? "kx6pEG" : "pDE7Gb")}</Text>
    <SourceGuildIdentity guild={guild} joinShown={joinShown} close={close} />
    {!joined && guild.stickers.length > 0 && <>
      <button type="button" className="sourceGuildMore wc-focus-ring" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Text tag="span" variant="body-xs/normal" color="none">{t("vtH5hn")}</Text><ChevronSmallDownIcon size="xs" />
      </button>
      {expanded && <div className="sourceStickerGrid" role="group" aria-label={guild.name}>
        {guild.stickers.map((item) => <Tooltip key={item.id} text={item.name}>
          <span onMouseEnter={() => setHovered(item.id)} onMouseLeave={() => setHovered(undefined)}>
            <StickerImage sticker={item} size={32} play={play && hovered === item.id} />
          </span>
        </Tooltip>)}
      </div>}
    </>}
  </section>;
}

function StickerDetails({ source, close, ...trigger }: Trigger & { source?: StickerSource | null; close(): void }) {
  const { scope, sticker } = trigger;
  const dialog = useRef<HTMLDivElement>(null);
  useFocusLock(dialog);
  const reduced = useReducedMotion();
  const play = useUserSetting(animateStickers) !== "never" && !reduced;
  const premium = hasNitroPerk(useCurrentUser(), 3);
  const target = useHasStickerPackTarget(scope.channelId);
  const guild = source?.type === "guild" ? source.guild : undefined;
  const joined = useAccess(() => isJoinedGuild(guild?.id));
  const local = guild?.id === scope.guildId;
  const visible = guild && (joined || guild.discoverable);
  const canJoin = visible && !joined && premium;
  function join() {
    if (!guild || !current(trigger)) return;
    close();
    joinDiscoveredServer(guild.id);
  }
  function purchase() {
    if (!current(trigger) || hasNitroPerk(getCurrentUser(), 3)) return;
    close();
    openNitroPurchase();
  }
  return <div ref={dialog} role="dialog" tabIndex={-1} aria-label={sticker.name} aria-busy={source === undefined}
    className="emojiSourcePopout stickerSourcePopout" onClick={(event) => event.stopPropagation()}>
    {source === undefined ? <Spinner type="pulsingEllipsis" animated={!reduced} aria-label={t("pfChQr")} /> : source?.type === "pack" ?
      <div className="sourceEmojiSection">
        <Text variant="heading-sm/semibold" selectable>{sticker.name}</Text>
        <Text variant="body-sm/normal">{tx(source.listed ? "auckXz" : "OzB6e3", { stickerPackName: source.pack.name })}</Text>
        <ul className="sourceStickerList">
          {source.pack.stickers.slice(0, 4).filter((item) => item.id !== sticker.id && item.available !== false).slice(0, 3).map((item) =>
            <li key={item.id} aria-label={item.name}><StickerImage sticker={item} size={80} play={play} /></li>)}
        </ul>
        {source.listed && target && <Button variant="secondary" size="small" fullWidth autoFocus onClick={() => {
          if (!current(trigger)) return;
          close();
          openStickerPack(scope.channelId, source.pack.id);
        }}>{t("GPy3Ar")}</Button>}
      </div> : <>
        <div className="sourceEmojiSection">
          <div className="sourceEmojiIdentity">
            <div className="sourceStickerArt"><StickerImage sticker={sticker} size={48} play={play} /></div>
            <div>
              <Text variant="body-md/semibold" selectable>{sticker.name}</Text>
              <Text variant="body-sm/normal">{joined ? t(premium ? (local ? "fZ0DiG" : "1f6D9m") : (local ? "jNphpt" : "lyD5ZW"))
                : visible ? t(premium ? "yHmoR9" : "IuXYch") : premium ? t("vZaScH")
                : tx("hGWuxU", { $link: (children, key) => <button key={key} type="button" className="sourceStickerLearn" onClick={purchase}>{children}</button> })}</Text>
            </div>
          </div>
          {visible && !premium && <Button fullWidth size="small" className="sourceEmojiAction" onClick={purchase}>{t("gl/XHJ")}</Button>}
          {canJoin && <Button fullWidth size="small" autoFocus className="sourceEmojiAction" onClick={join}>{t("riu2R5")}</Button>}
        </div>
        {visible && <GuildCard guild={guild} joined={joined} play={play} joinShown={!!canJoin} close={close} />}
      </>}
  </div>;
}
