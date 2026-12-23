import { safeURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";

export interface InviteReference {
  code: string;
  eventId?: string;
}

export const discordAppHosts: Readonly<Record<string, true | undefined>> = {
  "discord.com": true, "www.discord.com": true, "canary.discord.com": true, "ptb.discord.com": true,
  "discordapp.com": true, "www.discordapp.com": true,
};

export function inviteReference(input: string): InviteReference | undefined {
  if (/^[\w-]{1,128}$/.test(input)) return { code: input };
  if (input.includes("\\")) return;
  const raw = input.includes("://") ? input : `https://${input}`;
  const url = safeURL(raw);
  if (!url || url.username || url.password || url.port) return;
  const native = url.protocol === "discord:";
  if (!native && url.protocol !== "https:" && url.protocol !== "http:") return;
  const rawPath = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*(\/[^?#]*)?/i.exec(raw)?.[1];
  if (rawPath !== url.pathname) return;
  const pathname = native && url.hostname !== "-" ? `/${url.hostname}${url.pathname}` : url.pathname;
  const path = pathname.replace(/\/$/, "");
  const match = native || Object.hasOwn(discordAppHosts, url.hostname)
    ? /^\/invite\/([\w-]{1,128})$/.exec(path)
    : /^(?:www\.)?discord\.gg$/.test(url.hostname) ? /^\/([\w-]{1,128})$/.exec(path) : null;
  if (!match) return;
  const events = url.searchParams.getAll("event");
  if (events.length > 1 || (events.length === 1 && !snowflake(events[0]))) return;
  return events.length ? { code: match[1], eventId: events[0] } : { code: match[1] };
}
