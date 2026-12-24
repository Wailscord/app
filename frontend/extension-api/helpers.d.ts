import type { MouseEvent } from "react";
import type { DiscordData } from "./context";
import type { Channel, Message, StickerItem, User } from "./discord";

/**
 * Reads from the client's data in a component, and renders the component again when the result changes.
 *
 * ```tsx
 * const name = useData((data) => data.getGuild(id)?.name);
 * ```
 */
export declare function useData<T>(select: (data: DiscordData) => T): T;

/**
 * Follows a message and returns undefined once it is deleted. If the message comes from a search, pass it as `found`,
 * because its channel may never have been opened.
 */
export declare function useMessage(channelId: string, messageId: string, found?: Message): Message | undefined;

/** Whether the user streams, and whether names and other personal details should be hidden. */
export declare function useStreamerMode(): { enabled: boolean; hidePersonalInformation: boolean };

/** Renders the component again at a time in milliseconds since 1970. */
export declare function useDeadline(at: number): void;

/** Discord's permission bits, for `DiscordData.hasPermission`. */
export declare const Permissions: Readonly<Record<
  | "CREATE_INSTANT_INVITE" | "KICK_MEMBERS" | "BAN_MEMBERS" | "ADMINISTRATOR" | "MANAGE_CHANNELS" | "MANAGE_GUILD" | "ADD_REACTIONS"
  | "VIEW_AUDIT_LOG" | "PRIORITY_SPEAKER" | "STREAM" | "VIEW_CHANNEL" | "SEND_MESSAGES" | "MANAGE_MESSAGES" | "EMBED_LINKS" | "ATTACH_FILES"
  | "READ_MESSAGE_HISTORY" | "MENTION_EVERYONE" | "CONNECT" | "SPEAK" | "MUTE_MEMBERS" | "DEAFEN_MEMBERS" | "MOVE_MEMBERS"
  | "CHANGE_NICKNAME" | "MANAGE_NICKNAMES" | "MANAGE_ROLES" | "MANAGE_WEBHOOKS" | "MANAGE_EVENTS" | "MANAGE_THREADS"
  | "CREATE_PUBLIC_THREADS" | "CREATE_PRIVATE_THREADS" | "SEND_MESSAGES_IN_THREADS" | "MODERATE_MEMBERS",
  bigint
>>;

/** Whether a channel is a DM or group DM. */
export declare function isPrivateChannel(channel: Pick<Channel, "type">): boolean;
/** Whether a channel is a thread or forum post. */
export declare function isThread(channel: Pick<Channel, "type">): boolean;
/** Whether a conversation is an interview about a request to join a server. */
export declare function isInterviewChannel(channel: Channel | undefined): boolean;
/** Whether channels of a type can run an app. */
export declare function supportsChannelApp(type: unknown): boolean;

/** Formats a time in the user's language with a day.js style pattern, for example "L LT". */
export declare function formatDate(date: Date | number | string, format: string): string;
/** Formats how long ago a time was, for example "5 minutes ago". */
export declare function formatElapsed(instant: number | string, now?: number): string;
/** When a Discord ID was created, in milliseconds since 1970. */
export declare function timestampFromId(id: string): number;
/** The name with the old four-digit tag, if the user still has one. */
export declare function userTag(user: Pick<User, "username" | "discriminator">): string;
/** The language Wailscord is shown in, for example "en-US". */
export declare function getLocale(): string;

/** Props for an `<a>` that opens Discord links in the client and asks before it opens other sites. */
export declare function linkProps(url?: string | null, onClick?: (event: MouseEvent<HTMLAnchorElement>) => void): {
  href?: string;
  rel: string;
  target: string;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
  onAuxClick: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** The picture of a custom emoji by its ID, or of a standard one by its character. */
export declare function emojiUrl(key: string, options?: { animated?: boolean; size?: number }): string;
/** The picture of a sticker. Stickers with the format 3 are Lottie files. */
export declare function stickerUrl(sticker: Pick<StickerItem, "id" | "format_type">, size?: number): string;
/**
 * The address from which the client itself loads a file on Discord's servers. Use it to read the content with `fetch`, a
 * canvas or Web Audio. Other addresses come back unchanged.
 */
export declare function mediaUrl(url: string): string;

/** Joins class names and skips empty ones. */
export declare function cx(...parts: (string | false | null | undefined)[]): string;
