import { useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from "react";
import { Button, Popout, Spinner, Text, TextBadge, Tooltip, useFocusLock } from "@/components/common";
import { originalMessage } from "@/extensions/useDisplayedMessage";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { SoundboardSound } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { CircleInformationIcon, NitroWheelIcon, SoundboardIcon, VoiceNormalIcon } from "@/icons";
import type { MarkdownProps } from "@/markdown";
import { getChannel } from "@/stores/channel";
import { canReadHistory, canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { getMessage, type ClientMessage } from "@/stores/message";
import { guildIconURL } from "@/utils/cdn";
import { SoundmojiVolume } from "@/views/audio/SoundboardVolume";
import { canUseSoundsEverywhere, useSoundmojiPlayback, useSoundmojiSending } from "@/views/expression/soundmoji";
import { guildAcronym } from "@/views/guilds/ordering";
import { visitDiscoveredServer } from "@/views/guilds/visitDiscoveredServer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { AccessoryEmoji } from "../accessories/emoji";
import { isHistoryMessage } from "../constants";
import { currentEmojiPackScope, type EmojiPackScope } from "../emojiPackTarget";
import { readEmojiSource } from "../emojiSource";
import { messageRestriction } from "../restrictions";
import { lookupSoundGuild, pendingSound, type SoundGuild } from "./messageSounds";
import "../emojiSource.css";
import "./soundmoji.css";

interface Trigger {
  scope: EmojiPackScope;
  message: ClientMessage;
  sound: SoundboardSound;
}

export function soundRenderer(scope: EmojiPackScope | null, message: ClientMessage, compact = false): MarkdownProps["renderSound"] {
  if (!scope) return;
  return ({ sound, jumboable }) => <MessageSoundmoji key={`${scope.generation}:${message.id}`} scope={scope}
    message={message} sound={sound} jumbo={!!jumboable && !compact} />;
}

function current({ scope, message, sound }: Trigger) {
  return currentEmojiPackScope(scope) && canReadHistory(getChannel(scope.channelId)) &&
    getMessage(scope.channelId, message.id) === originalMessage(message) && !messageRestriction(message) &&
    (isHistoryMessage(message) || !!pendingSound(message, scope.account, sound.guild_id, sound.sound_id));
}

function SoundFace({ sound, jumbo }: { sound: SoundboardSound; jumbo: boolean }) {
  const { emoji_id, emoji_name } = sound;
  return <>
    {(emoji_id || emoji_name) && <AccessoryEmoji emoji={{ id: emoji_id ?? null, name: emoji_name ?? null }} size={jumbo ? 28 : 16} />}
    <span className="soundmojiName">{sound.name}</span>
  </>;
}

function SoundTooltip({ sound, nitro }: { sound: SoundboardSound; nitro: boolean }) {
  return <div className="soundmojiTooltip">
    <div className={nitro ? "soundmojiBanner" : "soundmojiBeta"}>
      {nitro && <><NitroWheelIcon size="xs" />{t("BMw+7I")}</>}
      <TextBadge>{t("oW0eUd")}</TextBadge>
    </div>
    <Text variant="body-md/semibold"><SoundboardIcon size="sm" />{sound.name}</Text>
    <Text variant="body-sm/normal">{t("D6eYmf")}</Text>
  </div>;
}

function MessageSoundmoji({ jumbo, ...trigger }: Trigger & { jumbo: boolean }) {
  const { scope, sound } = trigger;
  const { playing, play, stop, error } = useSoundmojiPlayback();
  const sending = useSoundmojiSending();
  const premium = useAccess(canUseSoundsEverywhere);
  const reduced = useReducedMotion();
  const active = playing === sound.sound_id;
  const nitro = sending && !premium && sound.guild_id !== "0" && sound.guild_id !== scope.guildId;
  const label = t("tuMUJ2", { emojiName: sound.emoji_name ?? "", soundName: sound.name });
  return <span className={jumbo ? "messageSoundmoji soundmojiJumbo" : "messageSoundmoji soundmojiInline"}>
    <Tooltip delay={500} text={<SoundTooltip sound={sound} nitro={nitro} />}>
      <button type="button" className="soundmojiPlay wc-focus-ring" aria-label={label} aria-pressed={active}
        onClick={(event) => {
          event.stopPropagation();
          if (active) stop();
          else if (current(trigger)) play(sound);
        }}>
        <SoundFace sound={sound} jumbo={jumbo} />
        {jumbo && active && !reduced && (sound.emoji_id || sound.emoji_name) && <span className="soundmojiBurst" aria-hidden="true">
          <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? null }} size={28} />
        </span>}
      </button>
    </Tooltip>
    {jumbo && <SoundActions key={String(sending)} {...trigger} sending={sending} premium={premium} />}
    {error && <Text tag="span" variant="body-xs/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </span>;
}

function ActionButton({ label, ...props }: ComponentPropsWithRef<"button"> & { label: string }) {
  return <Tooltip text={label} shouldShow={!props["aria-expanded"]}>
    <button type="button" aria-label={label} aria-haspopup="dialog" className="soundmojiAction wc-focus-ring" {...props} />
  </Tooltip>;
}

type Actions = Trigger & { sending: boolean; premium: boolean };

function SoundActions(props: Actions) {
  const { scope, sound, sending, message } = props;
  const [panel, setPanel] = useState<{ scope: EmojiPackScope; kind: "volume" | "info"; source?: SoundGuild | null }>();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => cancel.current?.(), [scope, message.id, sound.sound_id]);
  function close() {
    cancel.current?.();
    cancel.current = undefined;
    setPanel(undefined);
  }
  function open(kind: "volume" | "info") {
    if (!current(props)) return;
    cancel.current?.();
    if (kind === "volume" || !sending || sound.guild_id === "0" || getGuild(sound.guild_id)) {
      setPanel({ scope, kind, source: null });
      return;
    }
    setPanel({ scope, kind });
    const controller = new AbortController();
    const timeout = setTimeout(() => finish(null), 5000);
    cancel.current = () => { controller.abort(); clearTimeout(timeout); };
    function finish(source: SoundGuild | null) {
      if (controller.signal.aborted) return;
      cancel.current?.();
      if (current(props)) setPanel({ scope, kind, source });
      else close();
    }
    void lookupSoundGuild(sound, controller.signal, () => current(props)).then(finish, () => finish(null));
  }
  const shown = panel?.scope === scope ? panel.kind : undefined;
  return <span className="soundmojiActions" onClick={(event) => event.stopPropagation()}>
    <Popout position="top" shouldShow={shown === "volume"} onRequestOpen={() => open("volume")} onRequestClose={close}
      renderPopout={() => <VolumePanel />}>
      <ActionButton label={t("19lt24")}><VoiceNormalIcon size="sm" /></ActionButton>
    </Popout>
    <Popout position="right" shouldShow={shown === "info"} onRequestOpen={() => open("info")} onRequestClose={close}
      renderPopout={() => <SoundInfo {...props} source={panel?.source} close={close} />}>
      <ActionButton label={t("KVbJU/")}><CircleInformationIcon size="sm" /></ActionButton>
    </Popout>
  </span>;
}

function VolumePanel() {
  const ref = useRef<HTMLDivElement>(null);
  useFocusLock(ref);
  return <div className="emojiSourcePopout soundmojiVolume" role="dialog" tabIndex={-1} aria-label={t("19lt24")} ref={ref}>
    <SoundmojiVolume compact />
  </div>;
}

function description({ scope, sending, premium, sound }: Actions, joined: boolean, visible: boolean): MessageKey {
  if (!sending) return "x2kyyJ";
  if (sound.guild_id === "0") return "AabHep";
  if (!visible) return "MRYt06";
  if (!joined) return premium ? "GTJmaS" : "qRkWhZ";
  if (sound.guild_id === scope.guildId) return premium ? "p17MQJ" : "sj/imS";
  return premium ? "Lkbm5s" : "3Ru2/x";
}

function SoundInfo(props: Actions & { source?: SoundGuild | null; close(): void }) {
  const { sound, sending, premium, source, close } = props;
  const ref = useRef<HTMLDivElement>(null);
  useFocusLock(ref);
  const reduced = useReducedMotion();
  const id = sound.guild_id;
  const local = useAccess(() => {
    if (!getGuild(id)) return undefined;
    return isJoinedGuild(id) && canViewGuildContent(id) ? getGuild(id) : null;
  });
  const joined = !!local;
  const guild = local === undefined ? source : local && readEmojiSource({ type: "GUILD",
    guild: { id, name: local.name, features: local.features, icon: local.icon } });
  const icon = guild?.type === "GUILD" && guild.icon && guildIconURL({ id, icon: guild.icon }, 32, false);
  function activate() {
    if (!current(props) || !sending || canUseSoundsEverywhere() !== premium) return;
    close();
    if (!premium) openNitroPurchase();
    else if (source?.discoverable && !getGuild(id)) visitDiscoveredServer(id);
  }
  return <div ref={ref} className="emojiSourcePopout soundmojiInfo" role="dialog" tabIndex={-1} aria-label={sound.name} aria-busy={source === undefined}>
    {source === undefined ? <Spinner type="pulsingEllipsis" animated={!reduced} aria-label={t("pfChQr")} /> : <>
      <div className="soundmojiBeta"><TextBadge>{t("oW0eUd")}</TextBadge></div>
      <div className="sourceEmojiSection sourceEmojiIdentity">
        <div className="soundmojiSample"><SoundFace sound={sound} jumbo /></div>
        <Text variant="body-sm/normal">{t(description(props, joined, !!guild))}</Text>
      </div>
      {guild?.type === "GUILD" && <section className="sourceGuild">
        <Text variant="body-sm/medium" color="text-subtle">{t(joined ? "tGDabk" : "rnOmOa")}</Text>
        <div className="sourceGuildIdentity">
          {icon ? <img src={icon} alt="" /> : <span aria-hidden="true">{guildAcronym(guild.name)}</span>}
          <div>
            <Text variant="heading-sm/semibold">{guild.name}</Text>
            <Text variant="body-xs/normal" color="text-subtle">
              {guild.online != null && <span className="sourceGuildOnline">{t("LC+S+m", { membersOnline: guild.online })}</span>}
              {t(guild.discoverable ? "inyJqO" : "H29mx4")}
            </Text>
          </div>
        </div>
        {sending && (!premium || !joined) && <Button fullWidth size="small" className="sourceEmojiAction" onClick={activate}>
          {t(premium ? "riu2R5" : "pj0XBN")}
        </Button>}
      </section>}
    </>}
  </div>;
}
