import { useMemo } from "react";
import { Markdown, parseMessage } from "@/markdown";
import { useChannel } from "@/stores";
import type { MessageTextProps } from "../../../extension-api/components";

export function MessageText({ text, channelId }: MessageTextProps) {
  const channel = useChannel(channelId);
  const nodes = useMemo(() => parseMessage(text), [text]);
  return <Markdown nodes={nodes} channelId={channelId} guildId={channel?.guild_id} />;
}
