import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, Modal, Text, TextInput } from "@/components/common";
import { Shaker } from "@/components/common/Shaker";
import { announce } from "@/components/common/announce";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { XSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getCurrentUserId, getUser, isBlockedOrIgnored, isFriend, useCurrentUser, useRelationship, useRelationshipStore, useUser } from "@/stores";
import { addFriend, openPrivateChannel } from "@/stores/actions";
import { searchGuildMembers } from "@/stores/actions/composer";
import { addToGroupDM, createGroupDM, groupMemberLimit, splitRecipients } from "@/stores/actions/groupDM";
import { ringUsers } from "@/stores/actions/ringing";
import { restrictedServers } from "@/stores/actions/privacy";
import { getChannel } from "@/stores/channel";
import { useExperimentBucket } from "@/stores/experiments";
import { getGuild, useGuildStore } from "@/stores/guild";
import { memberOf, useMemberStore } from "@/stores/member";
import { useUserStore } from "@/stores/user";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { userAvatarURL } from "@/utils";
import { userName } from "@/utils/names";
import { privateCallRequest, useLiveVoice } from "@/views/audio/liveVoice";
import { useUIState } from "@/views/uiState";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { matchUsers } from "@/views/composer/autocomplete/queries";
import { dmRecipientIds } from "./dmRecipients";
import { confirmNewGroup, FullGroupModal, GroupDetailsForm, GroupInviteLink, GroupLimitBanner, MemberCount } from "./NewDMExtras";
import { InviteNonFriendsTip } from "./InviteNonFriendsTip";
import { listId, PeopleList, rowId, useCollapsed, visibleRows, type PickerRow, type PickerSection } from "./NewDMRows";
import "./newDM.css";

interface NewDMModalProps {
  channel?: Channel;
  location: string;
  onClose: () => void;
}

const nameOf = (user: User) => userName(user);
const byName = (a: PickerRow, b: PickerRow) => nameOf(a.user).toLowerCase().localeCompare(nameOf(b.user).toLowerCase());

function mutualGuilds(id: string) {
  const hidden = restrictedServers("messages");
  return memberOf(id).flatMap((guildId) => hidden.includes(guildId) ? [] : getGuild(guildId) ?? []);
}

function usePeople(query: string, existing: ReadonlySet<string>, searching: boolean, group: boolean): PickerSection[] {
  const users = useUserStore((s) => s.users), userVersion = useUserStore((s) => s.v);
  const members = useMemberStore((s) => s.v), relationships = useRelationshipStore((s) => s.v), guilds = useGuildStore((s) => s.v);
  const affinities = useUserAffinities((s) => s.users);
  useEffect(() => { void loadUserAffinities(); }, []);
  return useMemo(() => {
    const me = getCurrentUserId();
    const known = [...users.values()].filter((user) => user.id !== me && !user.bot && !user.is_provisional && !isBlockedOrIgnored(user.id));
    if (!query) {
      const listed = known.filter((user) => !(group && existing.has(user.id)));
      const rows = listed.filter((user) => isFriend(user.id)).map((user) => ({ user })).sort(byName);
      const close = new Set(affinities.map((row) => row.other_user_id));
      const suggested = listed.flatMap((user): PickerRow[] => {
        const shared = close.has(user.id) && !isFriend(user.id) ? mutualGuilds(user.id) : [];
        return shared.length ? [{ user, guilds: shared }] : [];
      }).sort(byName);
      const all = [...rows, ...suggested].sort(byName);
      return all.length ? [{ type: "friends", rows: all }] : [];
    }
    const friends: PickerRow[] = [], others: PickerRow[] = [];
    for (const { user } of matchUsers(query, known.filter((user) => !existing.has(user.id)), undefined, 1000)) {
      if (isFriend(user.id)) friends.push({ user });
      else {
        const shared = mutualGuilds(user.id);
        if (shared.length) others.push({ user, guilds: shared });
      }
    }
    const sections: PickerSection[] = [];
    if (friends.length) sections.push({ type: "friends", rows: friends });
    if (others.length || searching) sections.push({ type: "members", rows: others.slice(0, 100), loading: searching });
    return sections;
  }, [affinities, users, userVersion, members, relationships, guilds, query, existing, searching, group]);
}

function useMemberSearch(query: string) {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    if (!query) return;
    const { guilds } = useGuildStore.getState();
    if (guilds.size) searchGuildMembers([...guilds.keys()], query);
    const timer = setTimeout(() => setSettled(query), guilds.size ? 1200 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  return !!query && settled !== query;
}

function useSelection(room: number, atLimit: () => void) {
  const [selection, setSelection] = useState<string[]>([]);
  function toggle(id: string) {
    const removing = selection.includes(id), user = getUser(id);
    if (!removing && selection.length >= room) { atLimit(); return false; }
    setSelection(removing ? selection.filter((item) => item !== id) : [...selection, id]);
    if (user) announce(t(removing ? "JL1QSg" : "iyKU50", { username: nameOf(user) }), "polite");
    return !removing;
  }
  return { selection, toggle };
}

const failed = (error: unknown) => {
  if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("fEptJP"), { kind: "error" });
};

async function addPeople(channel: Channel, ids: string[], location: string) {
  const calling = useLiveVoice.getState().call?.channelId === channel.id;
  const id = await addToGroupDM(channel, ids, location);
  if (!calling || useLiveVoice.getState().call?.channelId !== channel.id) return;
  const group = getChannel(id);
  if (id === channel.id) await ringUsers(id, splitRecipients(ids).friends, "dm_invite");
  else if (group) privateCallRequest(group, "start")?.connect();
}

function submitPeople(channel: Channel | undefined, ids: string[], details: { name: string; icon: string | null }, location: string) {
  if (channel) {
    confirmNewGroup([...new Set([...dmRecipientIds(channel), ...ids])], () => void addPeople(channel, ids, location).catch(failed));
  } else if (ids.length > 1) confirmNewGroup(ids, () => void createGroupDM(ids, location, details).catch(failed));
  else void openPrivateChannel(ids[0], true, location).catch(failed);
}

function Recipient({ id, remove }: { id: string; remove(): void }) {
  const user = useUser(id);
  if (!user) return null;
  const name = nameOf(user);
  return <span className="dm-recipient">
    <img src={userAvatarURL(user, false, 32)} alt="" />
    <Text tag="span" variant="body-sm/normal" color="none">{name}</Text>
    <button type="button" className="wc-focus-ring" aria-label={t("txPV7k", { name })} onClick={remove}><XSmallIcon size="xs" /></button>
  </span>;
}

function NoPicker({ channel, onClose }: { channel?: Channel; onClose(): void }) {
  const [peer = ""] = channel?.type === ChannelType.DM ? dmRecipientIds(channel) : [];
  const user = useUser(peer), relationship = useRelationship(peer);
  const pending = relationship?.type === 4;
  if (!user) return <Modal title={t("jD1qzM")} subtitle={t("1x/UBX")} size="small" onClose={onClose}
    footer={<Button onClick={() => { useUIState.setState({ requestedFriendsTab: "add" }); navigate(channelPath(null)); onClose(); }}>{t("w5uwoI")}</Button>} />;
  return <Modal title={t("Xjlbvs")} subtitle={tx("eg+R9x", { username: user.username })} size="small" onClose={onClose}
    footer={<Button disabled={pending} onClick={() => { onClose(); void addFriend(user.id, "Group DM").catch(failed); }}>{t(pending ? "xMH6vD" : "PMsq/b")}</Button>} />;
}

export function NewDMModal(props: NewDMModalProps) {
  const { channel, onClose } = props;
  const me = useCurrentUser(), raised = useExperimentBucket("2026-06-nitro-gdm-cap-increase") === 1;
  const hasGuilds = useGuildStore((s) => s.guilds.size > 0);
  const blocked = useRelationshipStore((s) => {
    if (hasGuilds) return false;
    if (channel?.type === ChannelType.DM && ![...dmRecipientIds(channel)].every(isFriend)) return true;
    return ![...s.relationships.keys()].some(isFriend);
  });
  const limit = groupMemberLimit(me), upsell = raised && limit === 10 && !hasNitroPerk(me, 38);
  if (blocked) return <NoPicker channel={channel} onClose={onClose} />;
  const people = dmRecipientIds(channel).size + 1;
  if (channel && people >= limit) return raised ? <FullGroupModal upsell={upsell} onClose={onClose} /> :
    <Modal title={t("OtTQDz")} size="small" onClose={onClose}><Text>{t("xYr004", { number: limit })}</Text></Modal>;
  return <Picker {...props} limit={limit} raised={raised} upsell={upsell} />;
}

function listKey(event: KeyboardEvent, count: number, active: number, setActive: (index: number) => void) {
  if (!count || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return false;
  event.preventDefault();
  setActive((active + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
  return true;
}

function Picker({ channel, location, onClose, limit, raised, upsell }: NewDMModalProps & { limit: number; raised: boolean; upsell: boolean }) {
  const search = useRef<HTMLInputElement>(null), searchBar = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [shakes, setShakes] = useState(0), [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!shakes) return;
    setShaking(true);
    const timer = setTimeout(() => setShaking(false), 300);
    return () => clearTimeout(timer);
  }, [shakes]);
  const group = channel?.type === ChannelType.GROUP_DM;
  const existing = useMemo(() => dmRecipientIds(channel), [channel]);
  const term = useDeferredValue(query.trim().replace(/^@/, ""));
  const sections = usePeople(term, existing, useMemberSearch(term), group);
  const { collapsed, toggle: toggleSection } = useCollapsed();
  const rows = visibleRows(sections, collapsed);
  const room = limit - existing.size - 1;
  const { selection, toggle } = useSelection(room, () => {
    if (upsell) { setShakes((n) => n + 1); announce(t("KCD0Hp"), "polite"); }
  });
  const remaining = room - selection.length, total = limit - remaining;
  const current = Math.min(active, Math.max(0, rows.length - 1));
  const change = (value: string) => { setQuery(value); setActive(0); };
  function pick(id: string) {
    if (existing.has(id)) return;
    if (toggle(id) && query) change("");
    search.current?.focus();
  }
  function submit() {
    if (!selection.length) return;
    onClose();
    submitPeople(channel, selection, { name, icon }, location);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (listKey(event, rows.length, current, setActive)) return;
    const last = selection.at(-1);
    if (event.key === "Enter") {
      event.preventDefault();
      if (rows[current]) pick(rows[current].user.id);
    } else if (event.key === "Backspace" && !query && last) { event.preventDefault(); toggle(last); }
  }
  const subtitle = raised ? undefined : !channel ? t("t9mhPt", { number: limit }) : remaining <= 0 ? t("xYr004", { number: limit }) : t("barkEr", { number: remaining });
  const create = <Button disabled={!selection.length} onClick={submit}>{t(selection.length > 1 || channel ? "h1/FMu" : "bA875g")}</Button>;
  const people = selection.map(getUser).filter((user): user is User => user != null);
  return <Modal title={t(!channel ? "jD1qzM" : group ? "NB5DFD" : "PWkO7+")} subtitle={subtitle} className="dm-picker listModal" onClose={onClose}
    footerInput={group ? <GroupInviteLink channel={channel} /> : !channel && selection.length > 1 && <GroupDetailsForm people={people} name={name} setName={setName} icon={icon} setIcon={setIcon} />}
    footer={<>{!channel && <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>}{!group && create}</>}>
    <div className="modalListControls">
    {raised && <MemberCount count={total} />}
    <div className="dm-search" ref={searchBar}>
      <TextInput inputRef={search} autoFocus autoComplete="off" value={query} onChange={change} onKeyDown={onKeyDown} aria-label={t("5h0QOP")}
        placeholder={selection.length ? "" : t("5h0QOP")} helperText={t(selection.some((id) => !isFriend(id)) ? "xHuK72" : "FIHggl")}
        role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-controls={listId} aria-expanded={rows.length > 0}
        aria-activedescendant={rows.length ? rowId(current) : undefined}
        prefix={selection.length ? <span className="dm-recipients" role="group" aria-label={t("kHyiXs")}>
          {selection.map((id) => <Recipient key={id} id={id} remove={() => pick(id)} />)}</span> : undefined} />
      {group && <Button disabled={!selection.length} onClick={submit}>{t("OYkgVk")}</Button>}
    </div>
    <InviteNonFriendsTip target={searchBar} />
    </div>
    <PeopleList sections={sections} titled={!!term} collapsed={collapsed} toggleSection={toggleSection} active={current} setActive={setActive} group={group}
      pick={pick} isChecked={(id) => selection.includes(id) || existing.has(id)}
      isDisabled={(id) => existing.has(id) || (!selection.includes(id) && remaining <= 0 && !upsell)}
      overlay={upsell && remaining <= 0 && <Shaker shaking={shaking} intensity={1.4} className="dm-limitWrap"><GroupLimitBanner /></Shaker>} />
  </Modal>;
}
