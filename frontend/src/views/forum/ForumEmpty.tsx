import { Button, Heading, Text } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel, useCan } from "@/stores";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { useAccess } from "@/stores/channelAccess";
import { canPostExpression } from "@/stores/stickerAccess";
import { openForumExamples } from "./ForumExamples";

export function ForumEmpty({ channel, tagCount, focusComposer }: { channel: Channel; tagCount: number; focusComposer(): void }) {
  const manage = useCan(MANAGE_CHANNEL, channel);
  const writable = useAccess(() => canPostExpression(getChannel(channel.id)));
  const examples = !tagCount && manage && channel.type !== ChannelType.GUILD_MEDIA && channel.guild_id;
  return <div className="forumFirstPost">
    <Heading variant="heading-sm/semibold">{tagCount ? t("lvPci0", { numTags: tagCount }) : t("PwTMG0")}</Heading>
    <Text variant="body-sm/normal">{tagCount ? t("AAeye1", { numTags: tagCount }) : t("YtsXFD", { channelName: channel.name ?? "" })}</Text>
    {(examples || writable) && <Button size="small" variant="secondary" onClick={() => examples ? openForumExamples(examples) : focusComposer()}>{t(examples ? "DgatTQ" : "wOKE8I")}</Button>}
  </div>;
}
