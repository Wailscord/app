import { Avatar, Text } from "@/components/common";
import type { Channel, MessageSnapshot, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { getMember } from "@/stores";
import { useFetchedUser } from "@/stores/actions/people";
import { displayAvatarURL, displayName } from "@/utils";
import { calendarFormat } from "@/utils/dates";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";

interface Props { report: NonNullable<MessageSnapshot["moderator_report"]>; channel: Channel; timestamp: string }

export function ReportedBy({ report, channel, timestamp }: Props) {
  const guildId = channel.guild_id ?? undefined;
  const reporter = useFetchedUser(report.reporting_user_id);
  const author = useFetchedUser(report.reported_user_id);
  const profile = (user: User) => () => openUserProfileModal(user.id, guildId);
  const avatar = (user: User, size: 16 | 40) => <Avatar size={size} aria-hidden src={displayAvatarURL(user, getMember(guildId, user.id), guildId, false, size * 2)} />;
  return <div className="reportedMessage">
    <div className="reportedBy">
      {reporter && avatar(reporter, 16)}
      <Text variant="body-sm/medium" color="text-subtle">{reporter ? tx("+zqXZs", { username: reporter.username, onUserClick: (children, key) =>
        <button key={key} type="button" className="reportedByName wc-focus-ring" onClick={profile(reporter)}>{children}</button> }) : t("xpRjfS")}</Text>
      <Text variant="body-sm/medium" color="text-subtle"><time dateTime={timestamp}>{calendarFormat(timestamp)}</time></Text>
    </div>
    {author && <button type="button" className="reportedAuthor wc-focus-ring" onClick={profile(author)}>
      {avatar(author, 40)}<Text tag="span" variant="body-md/medium" color="text-strong">{displayName(author, getMember(guildId, author.id))}</Text>
    </button>}
  </div>;
}
