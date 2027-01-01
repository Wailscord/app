import { useEffect, useMemo, useState } from "react";
import { Modal, Spinner } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { requestMembers } from "@/stores/actions/members";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getMember, isMember, useMemberStore } from "@/stores/member";
import { isFriend, useRelationshipStore } from "@/stores/relationship";
import { getUser } from "@/stores/user";
import { MemberItem } from "@/views/members/MemberList";
import { openModal } from "./shared";
import "./friendsInServer.css";

const useAbsentFriends = defineStore(() => ({ v: 0, absent: new Map<string, Set<string>>() }));

on<{ guild_id: string; not_found?: string[] }>("GUILD_MEMBERS_CHUNK", ({ guild_id, not_found }) => {
  if (!not_found?.length) return;
  const { absent } = useAbsentFriends.getState();
  const ids = absent.get(guild_id) ?? new Set<string>();
  for (const id of not_found) ids.add(String(id));
  absent.set(guild_id, ids);
  touch(useAbsentFriends);
});
on("READY", () => useAbsentFriends.getState().absent.clear());

function FriendsInServer({ guild, onClose }: { guild: Guild; onClose: () => void }) {
  const [friends] = useState(() => [...useRelationshipStore.getState().relationships.keys()].filter(isFriend));
  const version = useMemberStore((state) => state.v);
  const missing = useAbsentFriends((state) => state.absent.get(guild.id));
  useAbsentFriends((state) => state.v);
  useEffect(() => requestMembers(guild.id, friends), [guild.id, friends]);
  const members = useMemo(() => {
    const name = (id: string) => (getMember(guild.id, id)?.nick ?? getUser(id)?.username ?? "").toLocaleLowerCase();
    return friends.filter((id) => isMember(guild.id, id) && getUser(id)).map((id) => ({ id, name: name(id) }))
      .sort((a, b) => a.name < b.name ? -1 : Number(a.name > b.name));
  }, [friends, guild.id, version]);
  const loading = friends.some((id) => !isMember(guild.id, id) && !missing?.has(id));
  return <Modal title={t("kYxEcH")} onClose={onClose}
    subtitle={t(loading ? "EtQnZi" : "OgMdNS", { numFriends: members.length, guildName: guild.name })}>
    {loading && <Spinner />}
    <div className="friendsInServer" role="list">
      {members.map(({ id }, index) => <MemberItem key={id} userId={id} guildId={guild.id} channelId="" index={index} total={members.length} quiet />)}
    </div>
  </Modal>;
}

export function openFriendsInServer(guild: Guild) {
  openModal((close) => <FriendsInServer guild={guild} onClose={close} />);
}
