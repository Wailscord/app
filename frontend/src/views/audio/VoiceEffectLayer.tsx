import { memo, useCallback, useContext, useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { LayerDocument } from "@/components/common/layer/Layer";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel, VoiceState } from "@/discord/types";
import { S, t } from "@/i18n";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { preloadEffectPlayer, VoiceEffectArt } from "./VoiceEffectArt";
import { subscribeVoiceEffects } from "./voiceEffectEvents";
import { voiceVisuals, type EffectTarget, type Visual } from "./voiceEffectVisuals";
import "./voiceEffectVisuals.css";

export interface VoiceEffectTargets {
  users: Map<string, EffectTarget>;
  remove?: (target: EffectTarget) => void;
}

export function VoiceEffectTarget({ targets, state, name }: { targets: VoiceEffectTargets; state: VoiceState; name: string }) {
  const { user_id, session_id } = state;
  const register = useCallback((host: HTMLSpanElement | null) => {
    if (!host) return;
    const target = { host, sessionId: session_id, name };
    targets.users.set(user_id, target);
    return () => {
      targets.users.delete(user_id);
      targets.remove?.(target);
    };
  }, [targets, user_id, session_id, name]);
  return <span className="voiceEffectTarget" ref={register} aria-hidden />;
}

const ParticleGroup = memo(function ParticleGroup({ visual }: { visual: Visual }) {
  const { emoji, kind, variant, duration } = visual;
  if (kind === "static") return <span className="voiceEffectStatic"><AccessoryEmoji emoji={{ ...emoji, animated: false }} size={32} /></span>;
  if (kind === "float") return <span className="voiceEffectFloat" data-path={variant}><AccessoryEmoji emoji={emoji} /></span>;

  const path = kind === "basic" ? "pop" : variant < 5 ? "bounce" : variant < 10 ? "fan" : variant < 16 ? "wave" : "sweep";
  const count = path === "pop" ? 1 : path === "wave" ? 12 : 5;
  const style = { "--effect-duration": `${duration}ms` } as CSSProperties;
  return <VoiceEffectArt visual={visual} fallback={<span className="voiceEffectTile" data-path={path} data-variant={variant} style={style}>
    {Array.from({ length: count }, (_, i) => {
      const lane = (i + variant) % count;
      const position = {
        "--column": lane % 4,
        "--row": Math.floor(lane / 4),
        "--cross": `${(lane - 2) * 17}cqh`,
        "--offset": `${(lane - 2) * 19}cqw`,
        "--delay": `${duration * i * 0.35 / count}ms`,
      } as CSSProperties;
      return <span key={i} style={position}><AccessoryEmoji emoji={emoji} size={32} /></span>;
    })}
  </span>} />;
});

interface Announcement {
  users: EffectTarget[];
  emojis: string[];
}

function announcementText({ users, emojis }: Announcement, privateNames: boolean) {
  const firstUsername = privateNames ? t(S.UNKNOWN_USER) : users[0].name;
  const emojiNames = emojis.join(", ");
  if (users.length === 1) return t("yZYxzF", { firstUsername, emojiNames });
  const secondUsername = privateNames ? t(S.UNKNOWN_USER) : users[1].name;
  if (users.length === 2) return t("8rmtbd", { firstUsername, secondUsername, emojiNames });
  return t("/okjv0", { firstUsername, secondUsername, count: users.length - 2, emojiNames });
}

export function VoiceEffectVisuals({ channel, targets }: { channel: Channel; targets: VoiceEffectTargets }) {
  const reduced = useReducedMotion();
  const privateNames = useStreamerMode(hidePersonalInformation);
  const [visuals, render] = useState<Visual[]>([]);
  const [announcement, announce] = useState<Announcement>();
  const owner = useContext(LayerDocument);
  useEffect(() => { if (!reduced) preloadEffectPlayer(); }, [reduced]);
  useLayoutEffect(() => {
    const document = owner ?? globalThis.document;
    const effects = voiceVisuals(!!channel.guild_id, reduced, render, (users, emojis) => announce({ users, emojis }));
    targets.remove = (target) => {
      effects.remove(target);
      announce((current) => current?.users.includes(target) ? undefined : current);
    };
    const unsubscribe = subscribeVoiceEffects(channel.id, (event) => {
      const target = targets.users.get(event.userId);
      if (!target || document.hidden || target.sessionId !== event.sessionId) return;
      if (event.emoji && event.animationType != null) announce(undefined);
      effects.receive(target, event);
    });
    function clear() {
      effects.remove();
      announce(undefined);
    }
    document.addEventListener("visibilitychange", clear);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", clear);
      delete targets.remove;
      clear();
    };
  }, [channel.id, channel.guild_id, targets, reduced, owner]);
  return <>
    <span className="hiddenVisually voiceEffectAnnouncement" aria-live="polite" aria-atomic>
      {announcement && announcementText(announcement, privateNames)}
    </span>
    <span className="voiceEffectLayer" aria-hidden>
      {visuals.map((visual) => visual.kind === "float" ? <ParticleGroup key={visual.key} visual={visual} /> :
        createPortal(<ParticleGroup visual={visual} />, visual.target.host, visual.key))}
    </span>
  </>;
}
