import { Fragment, useEffect, type ReactNode } from "react";
import { Avatar, Clickable, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { BookCheckIcon, CircleCheckIcon, CrownIcon } from "@/icons";
import { useMember, useUser } from "@/stores";
import { requestMembers } from "@/stores/actions";
import { getMemberActions, useMemberActions } from "@/stores/actions/memberActions";
import { guideAuthor } from "@/stores/actions/serverOnboardingGuide";
import { useAccess } from "@/stores/channelAccess";
import { displayAvatarURL, displayName } from "@/utils";
import { ChannelIcon } from "./ChannelIcon";
import { guideChannel, type GuideRow, type ServerGuide } from "./guide";
import { guideThumbnail } from "./guideMedia";

export function GuideWelcome({ guild, accountId, welcome }: { guild: Guild; accountId: string; welcome: NonNullable<ServerGuide["welcome_message"]> }) {
  const authorId = welcome.author_ids[0];
  const author = useUser(authorId);
  const member = useMember(guild.id, authorId);
  const me = useUser(accountId);
  const eligible = useAccess(() => !!authorId && guideAuthor(guild, authorId));
  useEffect(() => {
    if (authorId) requestMembers(guild.id, [authorId]);
  }, [guild.id, authorId]);
  if (!author || !eligible) return null;
  return <div className="guideCard guideWelcome">
    <Avatar className="guideWelcome-avatar" size={48} aria-label={author.username} src={displayAvatarURL(author, member, guild.id)} />
    <div className="guideWelcome-content">
      <div className="guideWelcome-author">
        <Text variant="body-sm/semibold" color="text-strong">{displayName(author, member)}</Text>
        {guild.owner_id === author.id && <CrownIcon size="xxs" color="var(--text-feedback-warning)" />}
      </div>
      <Text variant="body-md/medium">{welcome.message.split("[@username]").map((part, i) => <Fragment key={i}>
        {i > 0 && <Text tag="span" variant="body-md/semibold">@{displayName(me)}</Text>}{part}
      </Fragment>)}</Text>
    </div>
  </div>;
}

function Task({ title, subtitle, icon, done, label, selected, open, ref }: {
  title: string; subtitle?: string; icon: ReactNode; done?: boolean; label: string; selected?: boolean; open: () => void; ref?: (node: HTMLElement | null) => void;
}) {
  return <Clickable ref={ref} className="guideCard guideTask wc-focus-ring" aria-label={label} aria-current={selected || undefined} onClick={open}>
    {icon}
    <div className="guideTask-info">
      <Text variant="body-md/semibold" color="text-strong">{title}</Text>
      {subtitle && <Text variant="body-xs/normal" color="text-muted">{subtitle}</Text>}
    </div>
    {done === true && <CircleCheckIcon size="md" color="var(--status-positive)" secondaryColor="white" className="guideTask-status" />}
    {done === false && <span className="guideTask-status guideTask-open" />}
  </Clickable>;
}

export function GuideTasks({ guild, rows, visit, scrollTo }: {
  guild: Guild; rows: GuideRow[]; visit: (id: string, full: boolean) => void; scrollTo: (node: HTMLElement | null) => void;
}) {
  const progress = useMemberActions(() => getMemberActions(guild.id));
  useMemberActions((state) => state.v);
  const rules = useAccess(() => guild.rules_channel_id ? guideChannel(guild.id, guild.rules_channel_id) : undefined);
  if (!rows.length) return null;
  return <section className="guideTasks">
    <Heading level={3} variant="heading-lg/semibold">{t("LhlgY9")}</Heading>
    {rows.map(({ item, channel, selected }) => {
      const image = guideThumbnail(item, true);
      const done = !!progress?.completed.has(channel.id);
      const subtitle = `#${channel.name}`;
      return <Task key={channel.id} title={item.title} subtitle={subtitle} done={done} selected={selected} ref={selected ? scrollTo : undefined}
        label={t("FXFkPg", { title: `${item.title}, ${subtitle}`, status: t(done ? "g62IJl" : "DaELnU") })} open={() => visit(channel.id, true)}
        icon={image ? <img className={item.icon ? "guideTask-image" : "guideTask-emoji"} src={image} alt="" />
          : <span className="guideTask-glyph"><ChannelIcon channel={channel} guild={guild} /></span>} />;
    })}
    {rules && <Task title={t("K/i3iQ")} label={t("K/i3iQ")} open={() => visit(rules.id, true)}
      icon={<span className="guideTask-glyph"><BookCheckIcon size="xs" /></span>} />}
  </section>;
}
