import { t } from "@/i18n";
import { ActionError, DiscordAPIError } from "./messages";

type ThreadAction = "create" | "reopen" | "join";
const titles = {
  create: ["vWNFkx", "1KEdvB"], reopen: ["kwyWNX", "PeIE/r"], join: ["EMYJFi", "gtdVcs"],
} as const;

export function threadError(error: unknown, action: ThreadAction, post: boolean): unknown {
  if (!(error instanceof DiscordAPIError) || error instanceof ActionError) return error;
  const [forPost, forThread] = titles[action];
  const title = t(post ? forPost : forThread);
  const explain = (message: string, heading = title) => new ActionError(error, heading, message);
  if (action === "join") {
    return error.code === 30033 ? explain(t(post ? "QYyad3" : "abMwgm")) : explain(t("fEptJP"), t("j2d6Km"));
  }
  if (error.code === 160006) return explain(t(post ? "KGaiEK" : "P0wT5S"));
  if (error.code === 160007) return explain(t("jDMxz2"), t(titles[action][1]));
  if (action === "create" && error.code === 20016) return error;
  if (error.status === 429) return explain(t("Whhv4w"));
  if (action === "create") return error;
  if (error.status === 403) return explain(t(post ? "hIXtcT" : "96UEzi"));
  return explain(t("fEptJP"), t("j2d6Km"));
}
