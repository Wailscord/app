import { Text, Tooltip, cx } from "@/components/common";
import { t, tx } from "@/i18n";
import { ShieldIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { deleteFailedMessage } from "@/stores/actions/messages";
import { setAutoModNotice, type AutoModNotice } from "@/stores/autoModNotices";
import type { ClientMessage } from "@/stores";
import { fullTimestamp } from "@/utils/dates";
import "./autoModNotice.css";

const help = "https://support.discord.com/hc/articles/4421269296535";

export function RevertedMarker({ message }: { message: ClientMessage }) {
  return <> <Tooltip text={fullTimestamp(message.timestamp)} delay={750}>
    <span className="timestamp isEdited"><span className="edited">({t("Z7eEx9")})</span></span>
  </Tooltip></>;
}

export function AutoModNoticeRow({ message, notice, compact }: { message: ClientMessage; notice: AutoModNotice; compact: boolean }) {
  const dismiss = () => notice.edit ? setAutoModNotice(message.id) : deleteFailedMessage(message);
  return <div className={cx("autoModNotice", compact && "compact")} onClick={(event) => event.stopPropagation()}>
    <div className="autoModReason">
      <ShieldIcon size="xs" color="currentColor" />
      <Text variant="body-sm/normal" color="interactive-text-default">
        <Markdown nodes={parseMessage(notice.text, { allowHeading: false, allowList: false })} channelId={message.channel_id} />
      </Text>
    </div>
    <div className="ephemeralMessage">
      <span>{tx("uX3ecL", { count: 1, countMessages: 1,
        $link: (children, key) => <button type="button" key={key} onClick={dismiss}>{children}</button> })}</span>
      <Text tag="span" variant="body-xs/normal" color="interactive-text-default">{tx("Nd3Gh+", { helpUrl: help })}</Text>
    </div>
  </div>;
}
