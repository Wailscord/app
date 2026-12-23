import type { Message } from "@/discord/types";
import { messageText } from "@/views/chat/constants";

function shorten(text: string, limit: number) {
  return text.length > limit ? `${text.substring(0, limit)}...` : text;
}

export function threadNameFromMessage(message: Message | undefined): string {
  if (!message) return "";
  const title = message.embeds[0]?.title;
  if (title) return shorten(title, 40);
  if (message.poll?.question?.text) return shorten(message.poll.question.text, 80);
  const line = messageText(message, "summary").split("\n")[0].trim().replace(/^[ #-]+/, "");
  const parts = line.split(/((?:\s|[!@#$%^&*()_\-+={}[\]:";'<>?,./])+)/);
  let name = parts[0];
  for (const part of parts.slice(1)) {
    if (name.length + part.length > 40) break;
    name += part;
  }
  return shorten(name, 40);
}
