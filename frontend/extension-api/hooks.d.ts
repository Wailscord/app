import type { HTMLAttributes, ReactNode } from "react";
import type { PickableEmoji } from "./context";
import type { ClientStatus, Embed, Message, Role, StickerItem, User } from "./discord";

/** What the client suggests after an @ in a message box, with people first, then `globals`, then roles. */
export interface MentionSuggestions {
  /** `nick` is the nickname to show instead of the user's own name. */
  users: { user: User; nick: string | null }[];
  /** Texts such as "@everyone", which are inserted as they are. */
  globals: { text: string; description: string }[];
  roles: Role[];
}

/** A time that the client suggests after @time in a message box. */
export interface TimestampSuggestion {
  /** Seconds since 1970. */
  timestamp: string;
  /** One of Discord's styles: "t", "T", "d", "D", "f", "F", "s", "S" or "R". */
  format: string;
  description?: string;
  /** Draws a line above it. */
  divider?: boolean;
}

/** A slash command that the user can run in a channel. */
export interface TypedCommand {
  id: string;
  /** ID of its app, or "-1" for a command of the client itself. */
  applicationId: string;
  /** The full name, for example "role add". */
  name: string;
  /** `type` is Discord's type of the option, for example 3 for text. */
  options: { name: string; type: number; required: boolean }[];
}

/** A part of the client that isn't needed to chat. */
export type ClientPart =
  /** Entries above the DM list. */
  | "dms.library" | "dms.nitro" | "dms.shop" | "dms.familyCenter" | "dms.quests"
  /** The column beside the friends list. */
  | "friends.activeNow"
  /** Entries above the channel list. */
  | "server.boostGoal" | "server.shop"
  /** The promoted quest above the account panel, and quests in messages. */
  | "quests.bar" | "quests.embeds"
  /** The balance in the account menu. */
  | "account.orbs"
  | "composer.gift"
  /** Offers and promotions at the top of the window. */
  | "notices.offers"
  /** Bubbles that point at new features, and the word New beside them. */
  | "tips" | "newBadges"
  /** What people can put on their profile. */
  | "user.avatarDecoration" | "user.nameplate" | "user.nameStyle" | "user.serverTag" | "user.profileEffect" | "user.profileFrame";

/** A badge in a profile. */
export interface ProfileBadge {
  id: string;
  description: string;
  icon: string;
  link?: string;
}

/** A quest with what the user did for it. */
export interface Quest {
  id: string;
  config: {
    starts_at: string;
    expires_at: string;
    messages: { quest_name: string; game_title: string; game_publisher: string };
    rewards_config?: { rewards: { type: number; orb_quantity?: number; messages: { name: string } }[] };
  };
  user_status?: { enrolled_at?: string | null; completed_at?: string | null; claimed_at?: string | null } | null;
}

/** A part of the DM list. */
export interface DMSection {
  id: string;
  label?: string;
  channelIds: string[];
}

/** A GIF in the picker. */
export interface GifItem {
  id: string;
  /** The link that is sent. */
  url: string;
  /** The preview, which can be a video. It has to come from Klipy, Tenor, GIPHY or Discord. */
  src: string;
  /** The GIF as a picture. */
  gif_src: string;
  width: number;
  height: number;
}

/** Where the GIF picker gets its GIFs from. */
export interface GifSource {
  /** Shown in the search field. */
  name: string;
  search(query: string, options: { limit: number; format: "webm" | "webp" }): Promise<GifItem[]>;
  trending(limit: number): Promise<GifItem[]>;
  /** The categories on the first page, with a preview for the trending GIFs. */
  categories(): Promise<{ categories: { name: string; src: string }[]; preview?: string }>;
  /** Other searches that fit a search. */
  suggest(query: string): Promise<string[]>;
  /** Tells the source that the user sent one of the GIFs they found. */
  select(id: string, query: string): Promise<unknown>;
}

/** Something the user drags out of a list. */
export interface DropItem {
  kind: "user" | "channel" | "guild";
  id: string;
}

/**
 * Values inside the client that you can change with `ctx.hooks.add`. The first argument is the current value, the second
 * says where it is used, and you return the value to use. If several extensions use a hook, each one receives the result
 * of the one before, and one that throws is skipped.
 */
export interface Hooks {
  /** Whether the client asks before it opens a link to another site. */
  "link.confirm"(ask: boolean, context: { url: string }): boolean;
  /** Whether the client refuses to open a link to a site that Discord blocks as harmful. */
  "link.block"(block: boolean, context: { url: string }): boolean;
  /** Whether the client asks before it opens a file type that can contain a program. */
  "download.confirm"(ask: boolean, context: { url: string }): boolean;
  /** How many accounts the user can save for quick switching, which can't be less than the usual 5. */
  "accounts.limit"(limit: number): number;
  /**
   * The device that the shape of a status dot shows, for every status except offline. By default it is set only while the
   * user is online on nothing but their phone or headset.
   */
  "status.device"(device: "mobile" | "vr" | undefined, context: { userId: string; status: string; clients: ClientStatus }): "mobile" | "vr" | undefined;
  /** Whether an optional part of the client shows. */
  "ui.visible"(visible: boolean, context: { part: ClientPart }): boolean;
  /** The badges Discord shows in someone's profile. To add your own, use the slot `user.badges`. */
  "profile.badges"(badges: ProfileBadge[], context: { userId: string }): ProfileBadge[];
  /** The quests on the Quests page, in the order Discord suggests. */
  "quests.list"(quests: Quest[]): Quest[];
  /** Milliseconds the welcome picture of a new server shows before its first question. */
  "onboarding.introDuration"(duration: number, context: { guildId: string }): number;
  /** The picture on the home button in the list of servers. */
  "guilds.homeIcon"(icon: ReactNode): ReactNode;
  /**
   * The parts of the DM list, from top to bottom. By default there is a single one that has every DM and no label. A part
   * with a label gets a heading, and one without channels isn't shown.
   */
  "dms.sections"(sections: DMSection[]): DMSection[];
  /** The text below the message box that says who is typing, which is empty while nobody is. */
  "typing.label"(label: ReactNode, context: { channelId: string; guildId?: string; userIds: readonly string[] }): ReactNode;
  /** Minutes without input until the user's status turns to idle, or 0 if it never should. */
  "presence.idleAfter"(minutes: number): number;
  /** Whether the status leaves idle as soon as the user comes back. If you return false, call `ctx.presence.leaveIdle` yourself. */
  "presence.leaveIdle"(automatic: boolean): boolean;
  /** Minutes the user can be alone in a DM call before the client hangs up, or 0 if it never should. */
  "call.aloneLimit"(minutes: number, context: { channelId: string }): number;
  /** Whether someone's camera shows at first. The user can still turn it on or off in their menu. */
  "call.showCamera"(show: boolean, context: { userId: string }): boolean;
  /**
   * The text of a message when the user sends it, schedules it or saves an edit, with names of emoji already replaced.
   * `messageId` is set only for an edit, and `channelId` is missing for the first message of a DM that doesn't exist yet.
   */
  "message.content"(content: string, context: { channelId?: string; messageId?: string }): string;
  /**
   * A message the way the client shows it, for example in a chat or a search. Return a copy with your changes. When the
   * user copies or edits the message, they still get the original.
   */
  "message.display"(message: Message): Message;
  /** An embed before the client shows it. Return the same object for the same embed, otherwise it renders too often. */
  "message.embed"(embed: Embed, context: { channelId: string }): Embed;
  /** Whether the client asks before it pins or unpins a message. `pinned` is true for a pinned message. */
  "message.confirmPin"(ask: boolean, context: { channelId: string; messageId: string; pinned: boolean }): boolean;
  /**
   * The messages a channel shows, oldest first. The client has only a part of the history, so `hasMoreBefore` and
   * `hasMoreAfter` say where there is more. Return the same array if nothing changes.
   */
  "messages.list"(messages: readonly Message[], context: { channelId: string; hasMoreBefore: boolean; hasMoreAfter: boolean }): readonly Message[];
  /** The name of a file when the user uploads it to a channel. The client doesn't call this hook for voice messages. */
  "upload.filename"(name: string, context: { channelId: string; file: File }): string;
  /** Whether others see that the user is typing. The client asks each time before it tells Discord. */
  "typing.send"(send: boolean, context: { channelId: string }): boolean;
  /** Suggestions after an @ in a message box. `editing` says whether the message was already sent. */
  "mention.suggestions"(found: MentionSuggestions, context: { channelId: string; query: string; editing: boolean }): MentionSuggestions;
  /** Every emoji that matches what the user typed after a colon, best first. The client shows about ten. */
  "emoji.suggestions"(found: PickableEmoji[], context: { query: string }): PickableEmoji[];
  /**
   * Whether an emoji that needs Nitro stays locked while the user writes a message. If you unlock one, replace it in
   * `message.content`, because Discord doesn't accept it.
   */
  "emoji.locked"(locked: boolean, context: { emoji: PickableEmoji; channelId?: string }): boolean;
  /**
   * Attributes for the cell of an emoji in the picker, for example handlers for the pointer. `id` is the ID of a custom
   * emoji or the name of a standard one without its skin tone. The favorites have the section "favorites".
   * The picker itself handles `onPointerDown` there, because the user can drag them into a new order.
   */
  "emoji.cell"(attributes: HTMLAttributes<HTMLElement>, context: { emoji: PickableEmoji; id: string; section: string }): HTMLAttributes<HTMLElement>;
  /** Text to send instead of a sticker that needs Nitro. The user can pick the sticker only if you return one. */
  "sticker.text"(text: string | undefined, context: { sticker: StickerItem; channelId: string }): string | undefined;
  /** Whether a GIF from the picker goes into the message box instead of being sent. By default it does while the user holds Shift. */
  "gif.insert"(insert: boolean, context: { url: string; channelId: string }): boolean;
  /** Where the GIF picker gets its GIFs from. Return the same object each time, otherwise it loads them again. */
  "gif.source"(source: GifSource): GifSource;
  /** Whether the user can choose color themes without Nitro. Such a theme stays on this device. */
  "theme.unlocked"(unlocked: boolean): boolean;
  /** Whether the user can stream with every resolution and frame rate without Nitro. */
  "stream.unlocked"(unlocked: boolean): boolean;
  /** Suggestions for what the user typed after @time. */
  "timestamp.suggestions"(found: TimestampSuggestion[], context: { query: string }): TimestampSuggestion[];
  /**
   * The command that opens although the user only typed its name and never chose it from the list. `matches` are the
   * commands with that name, and `argument` is the text after it, which goes into the first option. While an extension
   * uses this hook, the list stays open after the name, and the client doesn't send a command as a message. A space
   * before the slash still does.
   */
  "command.typed"(command: TypedCommand | undefined, context: { channelId: string; matches: readonly TypedCommand[]; argument: string }): TypedCommand | undefined;
  /**
   * The text to insert when the user drops a person, channel or server on a chat, which is possible only while an
   * extension uses this hook.
   */
  "composer.drop"(text: string | undefined, context: { channelId: string; item: DropItem }): string | undefined | Promise<string | undefined>;
}

/** Name of a value that extensions can change. */
export type HookName = keyof Hooks;
