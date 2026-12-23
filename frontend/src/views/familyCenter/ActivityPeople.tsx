import type { ReactNode } from "react";
import { Avatar, Select, Text, Tooltip } from "@/components/common";
import type { User } from "@/discord/types";
import { CheckmarkSmallIcon, FlowerStarIcon, PartnerBadgeIcon } from "@/icons";
import { t } from "@/i18n";
import { fetchFamilyActivity, useFamilyCenter } from "@/stores/familyCenter";
import { displayAvatarURL, guildIconURL } from "@/utils";
import { guildAcronym } from "@/views/guilds/ordering";
import { LinkStatus, LinkType, type FamilyActivity, type FamilyGuild } from "./types";

function Portrait({ user, size = 40 }: { user: User; size?: 24 | 40 }) {
  return <Avatar src={displayAvatarURL(user, undefined, undefined, false, size * 2)} size={size} />;
}

export function ActivityAccount({ user, range, hideUserTag }: { user: User; range?: string; hideUserTag?: boolean }) {
  return <span className="familyAuditAccount"><Portrait user={user} size={range ? 40 : 24} />
    <span><Text tag="span" variant="body-md/medium" color="text-strong">{user.global_name ?? user.username}
      {!hideUserTag && <Text tag="span" variant="body-md/medium" color="text-muted">{`\u00a0(@${user.username})`}</Text>}
    </Text>{range && <Text tag="span" variant="body-sm/medium" color="text-muted">{range}</Text>}</span>
  </span>;
}

export function FamilyTeenPicker({ teenId, hideUserTag }: { teenId?: string; hideUserTag?: boolean }) {
  const state = useFamilyCenter();
  const options = state.links.flatMap(({ user_id, link_type, link_status }) => {
    if (link_type !== LinkType.Child || link_status !== LinkStatus.Active) return [];
    const user = state.users.get(user_id);
    return user ? [{ value: user_id, label: <ActivityAccount user={user} hideUserTag={hideUserTag} /> }] : [];
  });
  if (!options.length) return null;
  if (options.length === 1 && options[0].value === teenId) return options[0].label;
  const label = t("vORl9Q");
  return <Select aria-label={label} placeholder={label} options={options} value={teenId} disabled={state.busy != null}
    onChange={(id) => void fetchFamilyActivity(id).catch(() => undefined)} />;
}

export function UserActivity({ user, detail }: { user: User; detail: string }) {
  return <div className="familyActivityRow"><Portrait user={user} /><div>
    <Text variant="body-md/semibold" color="interactive-text-active">{user.global_name ?? user.username}</Text>
    <Text variant="body-sm/medium" color="text-subtle">{detail}</Text>
  </div></div>;
}

const acronymSizes = [18, 18, 16, 16, 14, 12];
function GuildPortrait({ guild }: { guild: FamilyGuild }) {
  const src = guildIconURL(guild, 40, true);
  if (src) return <Avatar src={src} size={40} />;
  const name = guildAcronym(guild.name);
  return <div aria-hidden className="familyGuildAcronym" style={{ fontSize: acronymSizes[name.length - 1] ?? 10 }}>{name}</div>;
}

function ActivityBadge({ guild }: { guild: FamilyGuild }) {
  const verified = guild.features?.includes("VERIFIED"), partner = guild.features?.includes("PARTNERED");
  if (!verified && !partner) return null;
  return <Tooltip position="bottom" text={t(verified ? partner ? "TX+iFC" : "iCehw9" : "hfYfEE")}>
    <span className="familyGuildBadge"><FlowerStarIcon width={16} height={16} color={verified ? "var(--icon-feedback-positive)" : "var(--brand-500)"} />
      {verified ? <CheckmarkSmallIcon size="xxs" color="white" /> : <PartnerBadgeIcon width={10} height={10} color="white" />}
    </span>
  </Tooltip>;
}

export function GuildActivity({ guild, detail }: { guild: FamilyGuild; detail?: string }) {
  const members = guild.approximate_member_count;
  const subtitle = detail ?? (members == null ? null : t("5JmNgg", { members }));
  return <div className="familyActivityRow"><GuildPortrait guild={guild} /><div>
    <Text variant="body-md/semibold" className="familyGuildName"><ActivityBadge guild={guild} />{guild.name}</Text>
    {subtitle != null && <Text variant="body-sm/medium" color="text-subtle">{subtitle}</Text>}
  </div></div>;
}

function interactions(messages: number, calls: number) {
  return t(messages === 0 && calls > 0 ? "L/Cj7S" : messages > 0 && calls === 0 ? "6X1F0i" : "IYqGMG", { messageCount: messages, callCount: calls });
}

function ActivityTarget({ name, detail, children }: { name: string; detail: string; children: ReactNode }) {
  return <Tooltip text={<><Text variant="body-sm/semibold">{name}</Text><Text variant="body-sm/medium">{detail}</Text></>}>
    <div role="img" tabIndex={0} className="familyActivityTarget wc-focus-ring" aria-label={`${name}: ${detail}`}>{children}</div>
  </Tooltip>;
}

export function TopInteractions({ log, users }: { log: FamilyActivity; users: ReadonlyMap<string, User> }) {
  const people = log.top_user_activities, servers = log.top_guild_activities;
  if (!people?.length && !servers?.length) return null;
  return <div className="familyTopInteractions">
    {!!people?.length && <section><Text variant="body-md/medium">{t("BxbvS7")}</Text><div>{people.map((entry) => {
      const user = users.get(entry.user_id);
      if (!user) return null;
      const detail = interactions(entry.dms_sent, entry.call_count);
      return people.length === 1 ? <UserActivity key={user.id} user={user} detail={detail} /> :
        <ActivityTarget key={user.id} name={user.username} detail={detail}><Portrait user={user} /></ActivityTarget>;
    })}</div></section>}
    {!!servers?.length && <section><Text variant="body-md/medium">{t("Lq9Set")}</Text><div>{servers.map((entry) => {
      const guild = log.guilds.find((server) => server.id === entry.guild_id);
      if (!guild) return null;
      const detail = interactions(entry.messages_sent, entry.call_count);
      return servers.length === 1 ? <GuildActivity key={guild.id} guild={guild} detail={detail} /> :
        <ActivityTarget key={guild.id} name={guild.name} detail={detail}><GuildPortrait guild={guild} /></ActivityTarget>;
    })}</div></section>}
  </div>;
}
