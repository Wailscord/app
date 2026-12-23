import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { Button, Popout, Scroller, cx, useFocusLock } from "@/components/common";
import type { MainActivityPoint } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { MemberSince } from "@/views/profile/ProfileBody";
import { ProfileHeader, ProfileName } from "@/views/profile/ProfileHeader";
import { useProfileData } from "@/views/profile/useProfileData";
import { AppChannelAnchor } from "./AppChannelAnchor";
import "@/views/profile/profile.css";

interface CardProps {
  userId: string;
  guildId: string;
  onOpen(): void;
  onClose(): void;
  expand(): void;
}

function MemberCard({ userId, guildId, onOpen, onClose, expand }: CardProps) {
  const data = useProfileData(userId, guildId, "cached");
  const card = useRef<HTMLDivElement>(null);
  useFocusLock(card);
  const mounted = useEffectEvent(() => {
    const node = card.current;
    if (document.hidden || !node?.checkVisibility({ visibilityProperty: true })) return onClose();
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
    onOpen();
  });
  const visibility = useEffectEvent(() => { if (document.hidden) onClose(); });
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(mounted);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  return <div ref={card} tabIndex={-1} role="dialog" aria-modal aria-label={t("KRe1Fk", { name: data.name })}
    className={cx("appChannelCard up-outer up-themeContainer user-profile-popout", data.theme.className)} style={data.theme.style}>
    <div className="up-inner">
      <ProfileHeader data={data} guildId={guildId} onClose={onClose} onOpenProfile={expand} />
      <Scroller className="up-body" fade>
        <ProfileName data={data} onOpen={expand} />
        <MemberSince data={data} guildId={guildId} />
      </Scroller>
      <div className="up-footer"><Button size="small" fullWidth onClick={expand}>{t("iXAna6")}</Button></div>
    </div>
  </div>;
}

export function AppChannelUserCard({ point, ...card }: CardProps & { point: MainActivityPoint }) {
  return <Popout position="right" align="top" shouldShow onRequestClose={card.onClose} renderPopout={() => <MemberCard {...card} />}>
    <AppChannelAnchor point={point} />
  </Popout>;
}
