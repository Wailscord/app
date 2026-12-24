import { Button, Spinner, Text, Tooltip } from "@/components/common";
import { ArrowLargeDownIcon, ChatCheckIcon } from "@/icons";
import { t } from "@/i18n";
import { markChannelRead } from "@/stores/actions";
import { dateFromId, isSameDay } from "@/utils";
import "./bars.css";

export function NewMessagesBar({ channelId, oldestUnreadId, count, estimated, onJump }: { channelId: string; oldestUnreadId: string; count: number; estimated: boolean; onJump: () => void }) {
  const timestamp = dateFromId(oldestUnreadId);
  const today = isSameDay(timestamp, new Date());
  const key = estimated ? (today ? "wvtbbG" : "tHqbtg") : (today ? "BctFH/" : "3wXb9P");
  return <div className="historyBar newMessagesBar barBase">
    <button className="barButtonMain" onClick={onJump} aria-label={t("z0Mkp3")}><Text tag="span" className="span" variant="body-sm/medium" color="none">{t(key, { count, timestamp })}</Text></button>
    <div className="buttonWrapper"><button className="barButtonAlt" onClick={() => markChannelRead(channelId)}><span className="markAsReadText">{t("e6RscS")}</span><ChatCheckIcon size="xs" className="barButtonIcon" /></button></div>
  </div>;
}

export function JumpToPresentBar({ loading, onJump }: { loading: boolean; onJump: () => void }) {
  return <div className="historyBar jumpToPresentBar bottomBar barBase">
    <Text className="barButtonMain" variant="body-sm/medium">{t("4EvBbw")}</Text>
    {loading ? <Spinner type="pulsingEllipsis" /> : <Button size="small" onClick={onJump}>{t("gpoQsB")}</Button>}
  </div>;
}

export function JumpToBottomButton({ onJump }: { onJump: () => void }) {
  const label = t("gpoQsB");
  return <Tooltip text={label} position="left">
    <button type="button" className="jumpToBottom wc-focus-ring" aria-label={label} onClick={onJump}><ArrowLargeDownIcon size="sm" color="currentColor" /></button>
  </Tooltip>;
}

export function ReplyReturnBar({ onJump }: { onJump: () => void }) {
  return <div className="historyBar jumpToPresentBar bottomBar barBase">
    <Text className="barButtonMain" variant="body-sm/medium">{t("1J6Xq7")}</Text>
    <Button size="small" onClick={onJump}>{t("k3RM8z")}</Button>
  </div>;
}

export function MessagesErrorBar({ loading, onRetry, error }: { loading: boolean; onRetry: () => void; error: Error | null }) {
  return <div className="historyBar messagesErrorBar bottomBar barBase" role="alert" title={error?.message}>
    <Text className="barButtonMain" variant="body-sm/medium" color="none">{t("1zUvlw")}</Text>
    <Button size="small" variant="secondary" disabled={loading} onClick={onRetry}>{loading ? <Spinner type="pulsingEllipsis" /> : t("TdQXA8")}</Button>
  </div>;
}
