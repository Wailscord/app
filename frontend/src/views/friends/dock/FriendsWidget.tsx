import { useEffect, useMemo, useState } from "react";
import { Avatar, Popout, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { FriendsIcon, GameControllerIcon, VoiceNormalIcon } from "@/icons";
import { t } from "@/i18n";
import { onRouteChange } from "@/router";
import {
  getPendingIncomingCount, gifAutoPlay, useActivities, useChannel, useCurrentUser,
  useOnlineDevice, useRelationshipStore, useStatus, useUserSetting, useUserStore,
} from "@/stores";
import { useChannelBarrier } from "@/stores/channelAccess";
import { userAvatarURL, userBannerURL } from "@/utils";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useCallName } from "@/views/audio/ScreenShare";
import { ActivityType, activityText, customStatusOf } from "@/views/members/activity";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import { StyledName } from "@/views/profile/StyledName";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useSettingsModal } from "@/views/settings/store";
import { WidgetChannels } from "./WidgetChannels";
import { createFriendsWidget, useWidgetIndicator, WidgetContext, type WidgetTab } from "./widgetFavorites";
import { useWidgetHistory } from "./widgetHistory";
import { WidgetPeople } from "./WidgetPeople";
import "./friendsWidget.css";

function Duration({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(seconds / 3600);
  const pad = (v: number) => String(v).padStart(2, "0");
  return <span className="friendsWidgetDuration" role="timer">{hours ? `${pad(hours)}:` : ""}{pad(Math.floor(seconds / 60) % 60)}:{pad(seconds % 60)}</span>;
}

function Banner({ account }: { account: string }) {
  const user = useCurrentUser();
  const status = useStatus(account);
  const device = useOnlineDevice(account);
  const activities = useActivities(account);
  const call = useLiveVoice((s) => s.call);
  const channel = useChannel(call?.channelId);
  const barrier = useChannelBarrier(channel, channel?.guild_id ?? null);
  const callName = useCallName(channel);
  const motion = !useReducedMotion();
  const play = useUserSetting(gifAutoPlay) && motion;
  const hidden = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (!user || user.id !== account) return null;
  const banner = !hidden && userBannerURL(account, user.banner, play, 600);
  const game = hidden ? undefined : activities.find((a) => a.type === ActivityType.PLAYING && a.application_id && a.name);
  const voice = call && channel && !barrier;
  const custom = hidden ? null : customStatusOf(activities);
  const label = game ? activityText(game).tooltip : voice ? callName : custom ? custom.state : null;
  const start = game ? game.timestamps?.start : voice ? call.connectedAt : undefined;
  const name = user.global_name || user.username;
  return <div className="friendsWidgetBanner" style={banner ? { backgroundImage: `url("${banner}")` } : undefined}>
    <div className="friendsWidgetUser">
      <Avatar size={40} status={presenceToAvatarStatus(status)} device={device} src={userAvatarURL(user, play, 64)} aria-hidden />
      <div className="friendsWidgetIdentity">
        <StyledName name={hideInvites ? redactInvites(name) : name} styles={user.display_name_styles} animated={motion} className="friendsWidgetName body-md/semibold" />
        {(label || custom?.emoji) && <div className="friendsWidgetSecondary body-xs/medium">
          {game ? <GameControllerIcon size="xxs" /> : voice ? <VoiceNormalIcon size="xxs" /> : custom?.emoji && <StatusEmoji emoji={custom.emoji} animate={play} />}
          {label && <span>{hideInvites ? redactInvites(label) : label}</span>}
        </div>}
      </div>
      {start != null && Number.isFinite(start) && <Duration start={start < 1e12 ? start * 1000 : start} />}
    </div>
  </div>;
}

const tabs = ["friends", "messages", "voice"] as const;
const labels = { friends: "TdEu5X", messages: "OIgYlQ", voice: "K3lovD" } as const;
function Tab({ tab, selected, select }: { tab: WidgetTab; selected: boolean; select(): void }) {
  const dot = useWidgetIndicator(tab);
  const reduced = useReducedMotion();
  return <button role="tab" type="button" className="friendsWidgetTab wc-focus-ring body-sm/medium" aria-selected={selected}
    tabIndex={selected ? 0 : -1} onClick={select}>
    {dot && <span className={cx("friendsWidgetDot", dot === "pulse" && !reduced && "pulsing")} aria-hidden />}
    {t(labels[tab])}
  </button>;
}

export function FriendsWidget({ account }: { account: string }) {
  useWidgetHistory();
  const session = useUserStore((s) => s.authSession);
  const widget = useMemo(() => createFriendsWidget(account), [account, session]);
  const pending = useRelationshipStore(() => getPendingIncomingCount() > 0);
  const [open, setOpen] = useState(false);
  const [tab, select] = useState<WidgetTab>("friends");
  const settings = useSettingsModal((s) => s.open);
  useEffect(() => { setOpen(false); }, [settings, widget]);
  useEffect(() => { if (open) return onRouteChange(() => setOpen(false)); }, [open]);
  const label = t("TdEu5X");
  return <Popout position="bottom" align="left" animation="none" autoInvert={false} ignoreModalClicks
    shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <WidgetContext.Provider value={widget}>
      <section role="dialog" aria-label={label} className="friendsWidget theme-dark images-dark">
        <Banner account={account} />
        <div className="friendsWidgetTabs" role="tablist" aria-label={label} onKeyDown={(event) => {
          const i = tabs.indexOf(tab);
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
            event.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length : event.key === "ArrowRight" ? (i + 1) % tabs.length : -1;
          if (next < 0) return;
          event.preventDefault();
          select(tabs[next]);
          event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
        }}>
          {tabs.map((id) => <Tab key={id} tab={id} selected={id === tab} select={() => select(id)} />)}
        </div>
        <div role="tabpanel" aria-label={t(labels[tab])} className="friendsWidgetContent">
          {tab === "friends" ? <WidgetPeople close={closePopout} /> : <WidgetChannels key={tab} tab={tab} close={closePopout} />}
        </div>
      </section>
    </WidgetContext.Provider>}>
    <button className="tbtn_clickable friendsWidgetButton" type="button" aria-label={label} aria-haspopup="dialog">
      <Tooltip text={label} position="bottom" labelChild={false} shouldShow={!open}>
        <span className="tbtn_badgeContainer"><FriendsIcon size="sm" />{pending && <span className="tbtn_badge" />}</span>
      </Tooltip>
    </button>
  </Popout>;
}
