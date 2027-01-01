import { useId, useMemo, type ReactNode } from "react";
import { Anchor, Avatar, Button, Clickable, ContextMenu, Heading, Popout, Scroller, Text, openContextMenu, type MenuEntry } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { libraryKey } from "@/discord/library";
import type { Activity, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { watchMemberStream } from "@/markdown/voiceInvite";
import { navigateToGuild } from "@/router";
import { openPrivateChannel } from "@/stores/actions";
import { setConsent, useDataConsents } from "@/stores/actions/consent";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getChannel } from "@/stores/channel";
import { useGuildStore } from "@/stores/guild";
import { libraryLauncher, useLibraryLaunchers, useLibraryStore } from "@/stores/library";
import { useVoiceStateStore } from "@/stores/voiceState";
import { displayName, userAvatarURL } from "@/utils";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { ActivityType, isSpotify } from "@/views/members/activity";
import { play } from "@/views/library/LibraryActions";
import { UserContextMenu, openUserProfileModal } from "@/views/profile";
import { useActivityGame } from "@/views/profile/activity/ActivityMenu";
import { STAGE_APP } from "@/views/profile/activity/heading";
import { useMemberGameActions } from "@/views/profile/ProfileGameActions";
import { ActivityPanelQuest, useActivityPanelQuest } from "@/views/quests/QuestPanels";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { openSettings } from "@/views/settings/store";
import { activeParties, type Party, type PartyActivity, type PartyStream } from "./activeParties";
import type { FriendRow } from "./filter";
import { ActivitySection, PartyIcon, StageSection, StreamSection, VoiceSection, joinParty, stageRoomId } from "./PartySections";
import { run } from "./RowActions";
import "./activeNow.css";

function played(activity: Activity) {
  const name = activity.name ?? "", start = activity.timestamps?.start ?? activity.created_at;
  if (!start) return name;
  const minutes = Math.max(0, Math.floor((Date.now() - start) / 60_000));
  if (minutes < 1) return t("Bf3PRU", { name });
  if (minutes < 60) return t("A9P+dT", { name, time: minutes });
  return minutes < 1440 ? t("KwVzfh", { name, time: Math.floor(minutes / 60) }) : t("hbUpBN", { name, time: Math.floor(minutes / 1440) });
}

function subtitle({ activities, voice, members }: Party) {
  const activity = activities[0]?.activity as Activity | undefined;
  if (activities.length > 1) return t("sau5tt");
  if (!activity) return voice ? t("grGyaf") : t("eXan7B");
  if (stageRoom(activity)) return t("+AJFJy");
  if (members.length === 1) switch (activity.type) {
    case ActivityType.PLAYING: return activity.platform === "xbox" ? t("tO8wOx") : played(activity);
    case ActivityType.STREAMING: return t("HyGHj7");
    case ActivityType.LISTENING: return t("NF5xop", { name: activity.name });
    case ActivityType.WATCHING: return t("pW3Ip3", { name: activity.name });
    default: return t("grGyaf");
  }
  return isSpotify(activity) ? t("rmnkz4") : played(activity);
}

const stageRoom = (activity: Activity) => stageRoomId(activity, STAGE_APP, (id) => !!getChannel(id));

function title({ friends, members }: Party) {
  const user1 = displayName(friends[0].user, null, friends[0].relationship);
  if (members.length === 1) return user1;
  const second = friends[1] as FriendRow | undefined;
  const user2 = second ? displayName(second.user, null, second.relationship) : displayName(members.find((user) => user.id !== friends[0].user.id));
  return members.length === 2 ? tx("t1DyC1", { user1, user2 }) : tx("5CSEcJ", { user1, user2, extras: members.length - 2 });
}

function watch({ state }: PartyStream, { voice }: Party) {
  if (voice) watchMemberStream(voice.channel, state);
}

function people(users: readonly User[], friends: readonly FriendRow[]): MenuEntry[] {
  return users.map((user) => {
    const row = friends.find((friend) => friend.user.id === user.id);
    return { type: "item", id: `member-${user.id}`, label: <span className="fp-menuPerson">
      <Avatar size={24} src={userAvatarURL(user, false, 48)} status={row && presenceToAvatarStatus(row.status)} />{displayName(user, null, row?.relationship)}
    </span>, action: () => openUserProfileModal(user.id) };
  });
}

function members({ friends, members: all, activities }: Party): MenuEntry[] {
  const playing = new Set(activities.flatMap(({ players }) => players.map((user) => user.id)));
  const others = all.filter((user) => !playing.has(user.id));
  if (activities.length <= 1 && !others.length) {
    const { party } = (activities[0]?.activity ?? {}) as Partial<Activity>, total = Math.max(all.length, party?.size?.[0] ?? 0), unknown = total - all.length;
    return [{ type: "group", id: "members", label: total > 1 ? t("C4WXvc", { memberCount: total }) : undefined, items: [...people(all, friends),
      ...(unknown ? [{ type: "item" as const, id: "unknown-members", label: t("6Kqn9M", { count: unknown }), disabled: true }] : [])] }];
  }
  return [...activities.map(({ activity, players }, index): MenuEntry => ({ type: "group", id: `members-${index}`, label: `${activity.name} - ${players.length}`, items: people(players, friends) })),
    { type: "group", id: "members-other", label: `${t("mIx+gG")} - ${others.length}`, items: people(others, friends) }];
}

function useLaunchActions(activities: readonly PartyActivity[]): MenuEntry[] {
  const { entries, launchers, pending } = useLibraryStore();
  useLibraryLaunchers(entries.size > 0 && activities.length > 0, Infinity);
  return activities.flatMap(({ activity }): MenuEntry[] => {
    const entry = [...entries.values()].find((row) => row.application.id === activity.application_id);
    const launcher = entry && libraryLauncher(entry, launchers);
    if (!entry || !launcher) return [];
    const { id, name } = entry.application;
    const running = launcher === "running", launching = pending.has(libraryKey(entry));
    return [{ type: "item", id: `play-${id}`, label: activities.length > 1 ? t("ZDZEJN", { name }) : t("XKUw8m"), disabled: running || launching,
      subtext: running ? t("gBme/4", { name }) : launching ? t("WtSQwG", { name }) : undefined, action: () => play(entry) }];
  });
}

function PartyMenu({ party, close }: { party: Party; close(): void }) {
  const { friends, voice, streams, activities } = party;
  const games = [...useMemberGameActions((activities[0]?.host ?? friends[0]).user, activities.length > 0), ...useLaunchActions(activities)];
  const entries: MenuEntry[] = [];
  if (party.members.length === 1) entries.push({ type: "item", id: "message", label: t("g33r/P"), action: () => run(openPrivateChannel(friends[0].user.id, true)) });
  const room: MenuEntry[] = voice ? [
    { type: "item", id: "join-voice", label: t("8yOlh9"), disabled: !voiceJoinRequest(voice.channel.id), action: () => joinParty(party) },
    { type: "item", id: "goto-server", label: t("RGgqm1"), action: () => navigateToGuild(voice.guild.id) },
  ] : [];
  room.push(...streams.map((stream): MenuEntry => ({ type: "item", id: `spectate-${stream.user.id}`, label: t("m09d0T", { streamerName: displayName(stream.user) }), action: () => watch(stream, party) })));
  if (room.length) entries.push({ type: "group", id: "room", items: room });
  if (games.length) entries.push({ type: "group", id: "play", items: games });
  return <ContextMenu inline aria-label={t("ogxXGq")} items={[...entries, ...members(party)]} onClose={close} />;
}

function PartyHeader({ party, promoted }: { party: Party; promoted: boolean }) {
  const { friends: [{ user, status }], activities } = party;
  const open = useActivityGame(activities[0]?.activity.application_id ?? undefined);
  const linked = (node: ReactNode) => open ? <Clickable className="an-clickable" onClick={(event) => { event.stopPropagation(); open(); }}>{node}</Clickable> : node;
  /* myoo-ignore: utf8-icons-in-code (Discord's text) */
  const detail = <Text variant="body-sm/normal" color="text-muted" className="an-text">{promoted ? `${t("l7clOK")} · ${t("o6FLcF")}` : subtitle(party)}</Text>;
  return <header className="an-header">
    <div onContextMenu={(event) => openContextMenu(event, (close) => <UserContextMenu user={user} onClose={close} />)}>
      <Avatar src={userAvatarURL(user, false, 64)} size={32} status={presenceToAvatarStatus(status)} aria-label={user.username} />
    </div>
    <div><Text variant="body-md/semibold" className="an-text">{title(party)}</Text>{linked(detail)}</div>
    {activities.length > 0 && linked(<PartyIcon activities={activities} />)}
  </header>;
}

function PartyCard({ party }: { party: Party }) {
  const { friends: [{ user }], activities, streams } = party;
  const quest = useActivityPanelQuest(activities.map(({ activity }) => activity));
  const stage = activities.map(({ activity }) => ({ id: stageRoom(activity as Activity), name: activity.name ?? "" })).find(({ id }) => id);
  return <Popout position="left" renderPopout={({ closePopout }) => <PartyMenu party={party} close={closePopout} />}>
    <Clickable className="an-card" aria-haspopup="menu" aria-label={displayName(user)}>
      <PartyHeader party={party} promoted={!!quest} />
      <VoiceSection party={party} />
      {stage?.id && <StageSection id={stage.id} name={stage.name} />}
      {streams.map((stream) => <StreamSection key={stream.user.id} party={party} stream={stream} />)}
      {activities.map((item) => stageRoom(item.activity as Activity) ? null : <ActivitySection key={`${item.activity.application_id ?? item.activity.name}`} item={item} party={party} />)}
      {quest && <div className="an-section" onClick={(event) => event.stopPropagation()}><ActivityPanelQuest quest={quest} /></div>}
    </Clickable>
  </Popout>;
}

function PersonalizationCard() {
  const consented = useDataConsents((s) => s.values?.personalization);
  const saving = useDataConsents((s) => s.saving);
  if (!useDiscoveryContent(DiscoveryContent.NOW_PLAYING_CONSENT_CARD, consented === false)) return null;
  return <div className="an-consent">
    <Heading variant="heading-sm/semibold">{t("HcbnMM")}</Heading>
    <Text variant="body-sm/normal">{tx("NkFrzN", { onPrivacyClick: "privacy", $link: (text, key) => <Anchor key={key} onClick={() => openSettings("data-privacy")}>{text}</Anchor> })}</Text>
    <div className="an-consentButtons">
      <Button size="small" fullWidth submitting={saving} onClick={() => run(setConsent("personalization", true))}>{t("ebojgD")}</Button>
      <Button size="small" fullWidth variant="secondary" onClick={() => run(dismissDiscoveryContent(DiscoveryContent.NOW_PLAYING_CONSENT_CARD))}>{t("f3Pet9")}</Button>
    </div>
  </div>;
}

function Column({ children }: { children: ReactNode }) {
  const id = useId();
  return <aside className="fp-nowPlayingColumn" aria-labelledby={id}><Scroller className="fp-nowPlayingScroller">
    <Heading level={2} variant="heading-lg/semibold" id={id} className="fp-nowPlayingHeader">{t("F4Zggw")}</Heading>
    <PersonalizationCard />{children}
  </Scroller></aside>;
}

export function ActiveNow({ rows }: { rows: FriendRow[] }) {
  const voice = useVoiceStateStore((s) => s.v), guilds = useGuildStore((s) => s.v);
  useDeadline((Math.floor(Date.now() / 60_000) + 1) * 60_000);
  const parties = useMemo(() => activeParties(rows), [rows, voice, guilds]);
  return <Column>{parties.length ? parties.map((party) => <PartyCard key={party.id} party={party} />) : <div className="fp-emptyCard">
    <Text variant="heading-sm/semibold" color="text-strong">{t("ngJ/5u")}</Text><Text variant="body-sm/normal" color="interactive-text-default">{t("99ZWxQ")}</Text>
  </div>}</Column>;
}
