import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Button, ContextMenu, Text, openContextMenu } from "@/components/common";
import type { MainActivityApplication, MainActivityRoom } from "@/discord/mainActivity";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, CircleCheckIcon, CircleErrorIcon, CircleInformationIcon, FlagIcon, MinimizeIcon, MoreHorizontalIcon, RefreshIcon, WindowLaunchIcon, XSmallIcon } from "@/icons";
import type { MainActivityToast } from "@/platform/native";
import { useChannelActivity } from "@/stores/channelActivity";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getUser, useUserStore } from "@/stores/user";
import { PlayerAvatar } from "@/views/chat/accessories/ActivityPlayers";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { openModal } from "@/views/menus/shared";
import { useLocalPrefs } from "@/views/settings/prefs";
import { confirmActivityReload } from "./ReloadActivity";

const variants = {
  message: { Icon: CircleInformationIcon, color: "var(--icon-strong)" },
  success: { Icon: CircleCheckIcon, color: "var(--icon-feedback-positive)" },
  failure: { Icon: CircleErrorIcon, color: "var(--icon-feedback-critical)" },
};

type ReadToast = (signal: AbortSignal) => Promise<MainActivityToast>;

export function AppChannelNotices({ next, fail }: { next: ReadToast; fail(reason: unknown): void }) {
  const [toast, setToast] = useState<MainActivityToast>();
  const [hidden, setHidden] = useState(document.hidden);
  const seconds = useLocalPrefs((s) => s.minToastSeconds);
  const read = useEffectEvent(next);
  const onError = useEffectEvent(fail);
  useEffect(() => {
    function update() {
      if (document.hidden) setToast(undefined);
      setHidden(document.hidden);
    }
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (hidden) return;
    if (toast) {
      const timer = window.setTimeout(() => setToast(undefined), Math.max(3, seconds) * 1000);
      return () => clearTimeout(timer);
    }
    const request = new AbortController();
    void read(request.signal).then((notice) => {
      if (!request.signal.aborted && !document.hidden) setToast(notice);
    }, (reason: unknown) => { if (!request.signal.aborted) onError(reason); });
    return () => request.abort();
  }, [toast, seconds, hidden]);
  const style = toast && variants[toast.type];
  return <div className="appChannelNotice" role="status" aria-atomic="true">{toast && style && <>
    <span className="appChannelDialogTag">{t("9RNkeF")}</span>
    <style.Icon size="xs" color={style.color} />
    <Text variant="body-sm/medium" color="text-strong" className="scroller-thin"><bdi>{toast.message}</bdi></Text>
  </>}</div>;
}

function ActivityParticipants({ app, room }: { app: MainActivityApplication; room: MainActivityRoom }) {
  const { joined, instance } = useChannelActivity(app, room.channelId);
  useRelationshipStore((s) => s.v);
  useUserStore((s) => s.v);
  if (!joined || !instance || room.instanceId !== instance.composite_instance_id || room.guildId !== instance.location.guild_id) return null;
  const users: User[] = [];
  for (const { user_id: id } of instance.participants) {
    const user = getUser(id);
    if (!user || isBlockedOrIgnored(id) || users.includes(user)) continue;
    users.push(user);
    if (users.length === 3) break;
  }
  if (!users.length) return null;
  return <span className="mainActivityParticipants">
    {users.map((user) => <PlayerAvatar key={user.id} user={user} guildId={room.guildId ?? null} size={24} />)}
  </span>;
}

function ActivityMenu({ app, channelId }: { app: MainActivityApplication; channelId: string }) {
  function report() {
    const owner = useUserStore.getState().authSession;
    if (owner) openModal((close) => <ReportApp app={app} source={{ entrypoint: "activity_ui_popout", channelId }} owner={owner} onClose={close} />);
  }
  return <Button variant="icon-only" size="small" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} title={t("UKOtz+")} aria-haspopup="menu"
    onClick={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("SS9Y6P")}
      items={[{ type: "item", id: "report-app", label: t("NgA5vp"), icon: FlagIcon, color: "danger", action: report }]} />)} />;
}

interface HeaderProps {
  app: MainActivityApplication;
  room: MainActivityRoom | null;
  nextToast?: ReadToast;
  audio?: ReactNode;
  pip: boolean;
  toggle?: () => void;
  reload?: () => void;
  popOut?: () => void;
  tall?: boolean;
  resize?: () => void;
  close(): void;
  fail(reason: unknown): void;
}

export function MainActivityHeader({ app, room, nextToast, audio, close, fail, pip, toggle, reload, popOut, tall, resize }: HeaderProps) {
  const view = t(pip ? "3ejJer" : "brPQ5U");
  const leave = t(toggle ? "R/FK4A" : "WAI6xu");
  return <div className={pip ? "mainActivityHeader theme-dark" : "mainActivityHeader"}>
    {pip && toggle ? <button type="button" className="mainActivityReturn wc-focus-ring" onClick={toggle} aria-label={view} title={t("mSfLs0")}>
      <ArrowSmallLeftIcon size="sm" color="currentColor" />
      <Text tag="span" variant="heading-sm/medium" color="text-strong" lineClamp={1}><bdi>{app.name}</bdi></Text>
    </button> : <Text variant="body-md/semibold" lineClamp={1}><bdi>{app.name}</bdi></Text>}
    {pip && room && <ActivityParticipants app={app} room={room} />}
    {nextToast && <AppChannelNotices next={nextToast} fail={fail} />}
    {audio}
    {resize && <Button variant="icon-only" size="small" icon={tall ? ChevronSmallDownIcon : ChevronSmallUpIcon} onClick={resize} aria-expanded={tall}
      aria-label={t(tall ? "2TiKgS" : "oN8bqe")} title={t(tall ? "2TiKgS" : "oN8bqe")} />}
    {reload && <Button variant="icon-only" size="small" icon={RefreshIcon} onClick={() => confirmActivityReload(reload)} aria-label={t("kHie4V")} title={t("kHie4V")} />}
    {popOut && <Button variant="icon-only" size="small" icon={WindowLaunchIcon} onClick={popOut} aria-label={t("3Zypbv")} title={t("3Zypbv")} />}
    {room && !pip && <ActivityMenu app={app} channelId={room.channelId} />}
    {toggle && !pip && <Button variant="icon-only" size="small" icon={MinimizeIcon} onClick={toggle} aria-label={view} title={view} />}
    <Button variant="secondary" size="small" icon={XSmallIcon} onClick={close} aria-label={leave} title={leave} />
    {pip && <span className="mainActivityGrip" aria-hidden><MoreHorizontalIcon size="xxs" color="currentColor" /></span>}
  </div>;
}
