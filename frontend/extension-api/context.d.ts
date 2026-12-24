import type { ComponentType, ReactNode } from "react";
import type {
  Attachment, Channel, CurrentUser, Dispatch, Embed, Emoji, Guild, GuildScheduledEvent, Member, Message, Presence, Reaction, Relationship, Role, SoundboardSound,
  StageInstance, Sticker, StickerItem, User, VoiceState,
} from "./discord";
import type { HookName, Hooks } from "./hooks";

/** Undoes a registration. Calling it twice does nothing. */
export type Unsubscribe = () => void;

/** A message and where it is. */
export interface MessageContext {
  message: Message;
  channel: Channel;
  guildId?: string;
}

/** A user, and the server or channel they were clicked in. */
export interface UserContext {
  user: User;
  guildId?: string;
  channelId?: string;
  member?: Member;
}

/** A channel, category, thread or DM. */
export interface ChannelContext {
  channel: Channel;
}

/** A server. */
export interface GuildContext {
  guild: Guild;
}

/** A role of a server. */
export interface RoleContext {
  role: Role;
  guildId: string;
}

/** An emoji, and its server if it is a custom one. */
export interface EmojiContext {
  emoji: Emoji;
  guildId?: string;
}

/** A button that greets somebody with a sticker, below the message that they joined or in a new DM. */
export interface GreetingContext {
  channel: Channel;
  guildId?: string;
  /** The message that the greeting answers, which is missing in a DM. */
  message?: Message;
  /** Stickers that Discord accepts here. The button uses one of them. */
  stickers: readonly StickerItem[];
  /** Sends the greeting with one of `stickers`. */
  greet(stickerId: string): Promise<void>;
}

/** A sticker. */
export interface StickerContext {
  sticker: StickerItem;
  /** The server that owns the sticker, which can differ from the one where it was sent. */
  guildId?: string;
}

/** A soundboard sound. */
export interface SoundContext {
  sound: SoundboardSound;
}

/** A file in a message. */
export interface AttachmentContext {
  attachment: Attachment;
  channelId: string;
  messageId: string;
}

/** A player for an audio file. */
export interface AudioPlayerContext {
  attachment: Attachment;
  playing: boolean;
  /**
   * Returns the Web Audio node that measures the sound, which all extensions share. Call it while the sound plays,
   * otherwise the system may refuse and you get undefined.
   */
  getAnalyser(): Promise<AnalyserNode | undefined>;
}

/** A scheduled event. */
export interface EventContext {
  event: GuildScheduledEvent;
}

/** A live Stage. */
export interface StageContext {
  stage: StageInstance;
}

/** What the Library knows about a game. */
export interface LibraryDetails {
  name: string;
  /** When the game was added, in milliseconds since 1970. */
  addedAt?: number;
  flags: number;
  /** Whether the user's status hides this game. */
  private: boolean;
  overlayDisabled: boolean;
  /** When access to the game changes next, in milliseconds since 1970, or Infinity. */
  changesAt: number;
}

/** A game in the Library. */
export interface LibraryContext {
  readonly applicationId: string;
  readonly branchId: string;
  readonly skuId: string;
  /** Whether the user can still use this game. Check it again after waiting for something. */
  isCurrent(): boolean;
  /** Returns undefined once the game is no longer current. */
  details(): LibraryDetails | undefined;
}

/** The app that Application Test Mode runs. */
export interface TestModeApplication {
  id: string;
  name: string;
  /** Whether it runs as an Activity inside the client. */
  embedded: boolean;
  /** Where a test build of the Activity is loaded from. */
  originUrl?: string;
  /** Whether it uses Discord's Social SDK. */
  socialLayer: boolean;
  /** How many Library branches it has. */
  branches?: number | "loading" | "unavailable";
}

/** Context menus extensions can add items to, keyed by what was right-clicked. */
export interface ContextMenuTargets {
  message: MessageContext & { source: "chat" | "search" };
  attachment: AttachmentContext;
  user: UserContext;
  channel: ChannelContext;
  guild: GuildContext;
  role: RoleContext;
  emoji: EmojiContext;
  sticker: StickerContext;
  greeting: GreetingContext;
  sound: SoundContext;
  event: EventContext;
  stage: StageContext;
  library: LibraryContext;
}

/** Name of a context menu. */
export type ContextMenuTarget = keyof ContextMenuTargets;

/** An entry in a context menu. */
export interface ContextMenuItem<C> {
  id: string;
  label: string | ((ctx: C) => string);
  /** Receives a size in pixels, as the icons in `@wailscord/api/icons` do. */
  icon?: ComponentType<{ size?: number }>;
  danger?: boolean;
  /** Hidden when it returns false. */
  visible?: (ctx: C) => boolean;
  onSelect?: (ctx: C) => void;
  children?: ContextMenuItem<C>[];
}

/** Places in the UI that render extension components, with the props each passes. */
export interface SlotProps {
  /** Between the header and the content of a message. */
  "message.above": MessageContext;
  /** Below a message's content and attachments. */
  "message.accessories": MessageContext;
  /** Inline in a message header after the timestamp. */
  "message.decorations": MessageContext;
  /** Buttons in the hover toolbar of a message. */
  "message.toolbar": MessageContext;
  /** Below the text field while the user edits a message. */
  "message.editor": MessageContext;
  /** Inside a reaction, after its count. `burst` says whether it counts super reactions. */
  "message.reaction": { message: Message; reaction: Reaction; burst: boolean };
  /** Below the card of a file that has no preview. */
  "attachment.file": AttachmentContext;
  /** Buttons under the preview of a text file. `complete` is false if the preview has only the start of the file. */
  "attachment.text": AttachmentContext & { text: string; complete: boolean };
  /** Below the controls of a player for an audio file. */
  "attachment.audio": AudioPlayerContext;
  /** In the box of an embed. `embed` is the original one, before the hook `message.embed`. */
  "message.embed": { embed: Embed; channelId: string };
  /** Icon buttons in the chat header toolbar, before the search bar. */
  "channel.header.toolbar": ChannelContext;
  /** Buttons in the message box, before those for GIFs and emoji. Use `ComposerButton`. */
  "composer.buttons": ChannelContext;
  /** Buttons on a file that waits in a message box. Use `UploadButton`. */
  "upload.actions": { channelId: string; file: File };
  /** Buttons on a file in a message, beside those to edit and remove it. Use `AttachmentButton`. */
  "attachment.actions": AttachmentContext;
  /** Beside the search field of the GIF picker. */
  "gif.picker.header": Record<string, never>;
  /** Sections at the end of the user profile popout and modal. */
  "user.profile.sections": UserContext;
  /** After the badges of a profile. The usual badge is an image of 22 by 22 pixels in a `Tooltip`. */
  "user.badges": UserContext;
  /** Inline after a name in the member list of a server. */
  "member.decorations": UserContext;
  /** Inline before the icons of a conversation in the list of DMs. */
  "dm.decorations": ChannelContext;
  /** Beside the name of a channel or category in the channel list of a server. */
  "channel.decorations": ChannelContext;
  /** Below the home button in the list of servers. */
  "guilds.top": Record<string, never>;
  /** Below the form that adds a friend. */
  "friends.add": Record<string, never>;
  /** Icon buttons in the account panel, beside the microphone. */
  "account.panel.buttons": Record<string, never>;
  /**
   * Buttons in the account switcher, beside the one that adds an account. `logIn` signs in with an account's token, saves
   * the account and switches to it. It rejects with a message for the user if Discord refuses the token. It works only
   * while the account switcher is open, and `signal` cancels it.
   */
  "accounts.actions": { logIn(token: string, signal?: AbortSignal): Promise<void> };
  /** Buttons in the Application Test Mode notice. They mount again for each new authorization. */
  "testMode.actions": { application: TestModeApplication };
  /** Below the controls of the user's stream, in the panel over the account. */
  "voice.stream": { channel: Channel; viewerIds: string[] };
  /** Items at the end of the server header dropdown. */
  "guild.header.menu": GuildContext;
  /** Rendered once at the app root, for overlays and floating panels. */
  "app.overlays": Record<string, never>;
}

/** Name of a place in the UI. */
export type SlotName = keyof SlotProps;

/** An emoji the user can pick. */
export type PickableEmoji =
  /** A standard emoji. `surrogates` is its text in a message, and `index` its position in Discord's list. */
  | { type: "unicode"; index: number; names: string[]; surrogates: string }
  | { type: "custom"; id: string; name: string; animated: boolean; guildId: string; available: boolean };

/** A page in the settings. */
export interface SettingsSection {
  id: string;
  label: string;
  /** Group in the settings sidebar. Defaults to "extensions". */
  group?: "user" | "app" | "extensions";
  component: ComponentType;
}

/** What a tab in the expression picker gets. */
export interface PickerTabProps {
  channelId: string;
  /** Sends a link right away and closes the picker, like a click on a GIF. */
  sendLink(url: string): void;
  /** Puts a link into the message box and closes the picker. */
  insertLink(url: string): void;
  close(): void;
}

/** A tab in the expression picker, beside those for GIFs and emoji. */
export interface PickerTab {
  id: string;
  label: string;
  component: ComponentType<PickerTabProps>;
}

/** A tab on the Friends page. */
export interface FriendsTab {
  id: string;
  label: string;
  component: ComponentType;
}

/** A notice outside the window. */
export interface Notice {
  title: string;
  body: string;
  /** Address of the client that a click opens, for example "/channels/@me". */
  path?: string;
}

/**
 * What the client knows about Discord. Reading it never sends a request. In a component, read it through
 * `useData` so that the component renders again after a change.
 */
export interface DiscordData {
  /** A value that stays the same until the user signs out or in again. Undefined while signed out. */
  getLogin(): object | undefined;
  getCurrentUser(): CurrentUser | undefined;
  getUser(id: string): User | undefined;
  /** Every user the client knows, for example from servers, DMs and the friend list. */
  getUsers(): User[];
  /** The name the client shows, which is the nickname if there is one. */
  getDisplayName(userId: string, guildId?: string | null): string;
  /** The picture the client shows, or the standard one of an unknown user. */
  getAvatarUrl(userId: string, guildId?: string | null): string;
  getGuilds(): Guild[];
  getGuild(id: string): Guild | undefined;
  getChannel(id: string): Channel | undefined;
  /** The name of a channel without #, or the names of the other people in a DM. */
  getChannelName(id: string): string | undefined;
  /**
   * People who can see a channel, including the user and bots. In a big server the client knows only some of them. In a
   * private thread it knows only those who wrote something, until the user opens the member list.
   */
  getChannelMembers(channelId: string): User[];
  /** Channels and categories of a server. */
  getGuildChannels(guildId: string): Channel[];
  /** Active threads and forum posts under a channel. */
  getActiveThreads(guildId: string, parentId: string): Channel[];
  /** DMs and group DMs. */
  getPrivateChannels(): Channel[];
  getMember(guildId: string, userId: string): Member | undefined;
  getRole(guildId: string, roleId: string): Role | undefined;
  /** Roles of a server, highest first. */
  getRoles(guildId: string): Role[];
  getEmojis(guildId: string): Emoji[];
  /** An emoji by the ID of a custom one, or by the name or the character of a standard one. */
  getEmoji(key: string): PickableEmoji | undefined;
  /**
   * Emoji that match a text, in the order of the client's own suggestions. The limit defaults to 10. Like
   * `getFavoriteEmojis`, it returns new objects each time, so call it in `useMemo` in a component and not in `useData`.
   */
  searchEmojis(query: string, limit?: number): PickableEmoji[];
  /** The user's favorite emoji. Empty until the client has loaded them, which it does for the emoji picker and the hook `emoji.suggestions`. */
  getFavoriteEmojis(): PickableEmoji[];
  /**
   * Whether the user can send a custom emoji in a channel, or in a new DM if you leave out the channel. It is "nitro" if
   * only Nitro is missing, and "unavailable" for every other reason.
   */
  getEmojiAccess(emojiId: string, channelId?: string): "ready" | "nitro" | "unavailable";
  getStickers(guildId: string): Sticker[];
  /** A soundboard sound, if the user may manage it. */
  getSound(guildId: string, soundId: string): SoundboardSound | undefined;
  /** The Stage that runs in a channel, if the user can see it and it still has this ID. */
  getStage(channelId: string, stageId: string): StageInstance | undefined;
  /** A scheduled event the user can see. */
  getEvent(guildId: string, eventId: string): GuildScheduledEvent | undefined;
  /** Loaded messages of a channel, oldest first. */
  getMessages(channelId: string): Message[];
  getMessage(channelId: string, messageId: string): Message | undefined;
  getPresence(userId: string): Presence | undefined;
  /** IDs of the people who are typing in a channel. In a server, Discord reports them only while the user has it open. */
  getTypingUsers(channelId: string): string[];
  /** Whether a channel is muted, also through its category or server. */
  isMuted(channelId: string): boolean;
  /** Channels of a server with something unread, or DMs and groups with null. */
  getUnreadChannels(guildId: string | null): string[];
  /** Where a user is in a call, if the client knows it. */
  getVoiceState(userId: string): VoiceState | undefined;
  getRelationships(): Relationship[];
  getSelectedGuildId(): string | null;
  getSelectedChannelId(): string | null;
  /** Whether the user has a permission in a channel or server, for example `Permissions.MANAGE_MESSAGES`. */
  hasPermission(permission: bigint, channelOrGuildId: string): boolean;
  canViewGuild(guildId: string): boolean;
  /** Whether the user can open a channel. Age gates and unopened spoiler channels count as closed. */
  canViewChannel(channelId: string): boolean;
  /** Whether the user can read earlier messages of a channel. False for message requests nobody accepted yet. */
  canReadHistory(channelId: string): boolean;
  /** Whether the channel lets the user download files. */
  canDownload(channelId: string): boolean;
}

/** How a short notice looks. */
export interface ToastOptions {
  kind?: "info" | "success" | "error";
  durationMs?: number;
}

/** A system Wailscord runs on. */
export type Platform = "macos" | "windows" | "linux" | "android";

/** Optional parts of a request. */
export interface RequestOptions {
  query?: Record<string, string | string[]>;
  body?: unknown;
  /** Shown in the server's audit log. */
  reason?: string;
}

/** A file to upload. */
export interface UploadInput {
  file: File;
  description?: string;
  spoiler?: boolean;
}

/** An uploaded file, for the list `attachments` in the body of a request. */
export interface UploadedFile {
  id: string;
  filename: string;
  uploaded_filename: string;
  description?: string;
  is_spoiler?: boolean;
}

/** A message to send. */
export interface OutgoingMessage {
  content?: string;
  files?: UploadInput[];
  /** ID of a message in the same channel that this one answers. */
  replyTo?: string;
}

/** An error Discord answered a request with. */
export interface DiscordError extends Error {
  /** HTTP status. */
  status: number;
  /** Discord's error code, or 0. */
  code: number;
}

/** Optional parts of a request to another site. */
export interface FetchOptions {
  /** Defaults to GET. */
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

/** A Discord object that an AI agent named in a tool call, after the check that it may use it. */
export interface ToolTarget {
  kind: string;
  ids: string[];
  guildId?: string;
  channelId?: string;
  applicationId?: string;
  /** The agent may see the channel but not its messages. */
  historyDenied?: boolean;
  dm?: boolean;
}

/** A call of a tool from the manifest. */
export interface ToolCall<T = Record<string, unknown>> {
  name: string;
  arguments: T;
  /** The referenced objects in the order of the manifest. An absent argument has no target. */
  targets?: ToolTarget[];
}

/** A picture or video for the media viewer. */
export interface MediaItem {
  url: string;
  filename?: string;
  description?: string;
  /** The address of the video, if it is one. */
  videoUrl?: string;
}

/** Appearance and chat settings that stay on this device. */
export type DeviceSettings = Readonly<Record<string, string | number | boolean | null>>;

/** Notification settings of a server. Fields that are left out stay as they are. */
export interface GuildNotificationSettings {
  muted?: boolean;
  /** 0 for every message, 1 for mentions, 2 for nothing, 3 for the server's default. */
  message_notifications?: 0 | 1 | 2 | 3;
  suppress_everyone?: boolean;
  suppress_roles?: boolean;
  mute_scheduled_events?: boolean;
  /** 0 for the default, 1 for off, 2 for on. */
  notify_highlights?: 0 | 1 | 2;
  mobile_push?: boolean;
  hide_muted_channels?: boolean;
  /** Per channel ID. */
  channel_overrides?: Record<string, { muted?: boolean; collapsed?: boolean; message_notifications?: 0 | 1 | 2 | 3 }>;
}

/** What members of a server may do. */
export interface GuildPrivacy {
  /** Send the user DMs. */
  messages: boolean;
  /** Send message requests without a filter. */
  requests: boolean;
  /** See the user's activity. */
  activity: boolean;
  /** Join the user's activity. */
  joining: boolean;
}

/** What your frontend works with. Wailscord removes everything you added through it when the extension stops. */
export interface ExtensionContext {
  readonly id: string;
  readonly platform: Platform;
  /** What the client knows about Discord. */
  readonly data: DiscordData;
  /** The extension's own backend. */
  readonly backend: {
    /** Calls a method the backend registered with `Host.Handle`. */
    call<T = unknown>(method: string, args?: unknown): Promise<T>;
    /** Receives events the backend sends with `Host.Emit`. */
    on<T = unknown>(event: string, fn: (payload: T) => void): Unsubscribe;
  };
  readonly discord: {
    /**
     * Sends a request to Discord's API. The path starts after `/api/v9`. GET needs the permission `discord.read`, and
     * other methods need `discord.write`. The promise rejects with a `DiscordError` if Discord refuses.
     */
    request<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;
    /** Calls `fn` before the client itself sends a request that changes something, for example when the user leaves a server. */
    onRequest(fn: (request: { method: string; path: string }) => void): Unsubscribe;
    /** Uploads files for a message in a channel. Needs `discord.write`. */
    upload(channelId: string, files: UploadInput[]): Promise<UploadedFile[]>;
    /** Sends a message like the user would, with files if there are any. Needs `discord.write`. */
    sendMessage(channelId: string, message: OutgoingMessage): Promise<Message>;
    /**
     * Loads people who used a reaction, sorted by ID, so that `ctx.data` knows them too. The limit defaults to 100. For
     * the next page, set `after` to the last ID of the page before. Needs `discord.read`.
     */
    getReactionUsers(message: Message, emoji: Emoji, options?: { burst?: boolean; limit?: 3 | 100; after?: string }): Promise<User[]>;
    /** Receives gateway events of one type, or of every type with "*". */
    on(type: string, fn: (dispatch: Dispatch) => void, options?: { early?: boolean }): Unsubscribe;
  };
  /** Values inside the client that the extension changes, for example the text of a message before it is sent. */
  readonly hooks: {
    add<N extends HookName>(name: N, fn: Hooks[N], options?: { order?: number }): Unsubscribe;
    /** Asks all hooks again and updates the interface. Call it when something your hooks use has changed, except settings. */
    refresh(): void;
  };
  /** Tools from the manifest that have `"frontend": true`. */
  readonly tools: {
    /** Runs a tool when an AI agent calls it. The result has to be JSON. */
    handle<T = Record<string, unknown>>(name: string, fn: (call: ToolCall<T>) => unknown): Unsubscribe;
  };
  /**
   * Sends a request to another website, without the limits of a browser. An answer can have up to 32 MB. Needs the
   * permission `network`.
   */
  fetch(url: string, options?: FetchOptions): Promise<Response>;
  /** The message box of a channel. */
  readonly composer: {
    /** The unsent text of a channel, or an empty string. */
    getDraft(channelId: string): string;
    /** The unsent texts of all channels by channel ID. */
    getDrafts(): ReadonlyMap<string, string>;
    /** Replaces the unsent text. */
    setDraft(channelId: string, text: string): void;
    onDraftsChange(fn: () => void): Unsubscribe;
    /** Inserts text and a space at the cursor and focuses the message box. Returns false if the channel's message box isn't open. */
    insert(channelId: string, text: string): boolean;
    /** Attaches files to the next message. If they are too large or too many, it tells the user and returns false. */
    addFiles(channelId: string, files: File[]): boolean;
    /** Exchanges a file that waits in the message box. Returns false if it is gone or the new one is too large. */
    replaceFile(channelId: string, file: File, next: File): boolean;
  };
  /** The user's favorite emoji, which Discord keeps in their account. Needs the permission `discord.write`. */
  readonly favorites: {
    /** Loads the favorites, so that `ctx.data.getFavoriteEmojis` returns them. */
    load(): Promise<void>;
    /**
     * Sorts the favorite emoji. The order consists of the IDs of custom emoji and the names of standard ones, and
     * favorites that are missing from it keep their place.
     */
    setEmojiOrder(order: readonly string[]): void;
  };
  /** Files on the user's device. */
  readonly files: {
    /** Asks the user where to save a file, which can have up to 45 MB. Returns false if they cancel. */
    save(file: File): Promise<boolean>;
    /**
     * Renews the addresses of files on Discord's servers, which work for about a day. Addresses of attachments expire,
     * so call it before you show or send those you saved. The result has the same order, with null for a file that is gone.
     */
    refreshUrls(urls: readonly string[]): Promise<(string | null)[]>;
    /**
     * Saves files of a message into a folder and never overwrites one. The user chooses the folder the first time, and
     * again if you set `askForFolder`. Returns undefined if they cancel.
     */
    saveAttachments(target: { channelId: string; messageId: string; attachmentIds: string[]; askForFolder?: boolean }):
      Promise<{ folder: string; saved: number; failed: number } | undefined>;
  };
  /** The settings from the manifest. */
  readonly settings: {
    get(): Record<string, unknown>;
    /** Returns the settings in a component and renders it again after a change. */
    use(): Record<string, unknown>;
    set(key: string, value: unknown): Promise<void>;
    onChange(fn: (settings: Record<string, unknown>) => void): Unsubscribe;
  };
  /** Values that stay after a restart and that the backend sees too. Needs the permission `storage`. */
  readonly storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
  };
  /** Objects that frontends share with each other. Services of backends are separate. */
  readonly services: {
    provide(name: string, service: unknown): Unsubscribe;
    /** Returns a service if a running extension provides it. */
    get<T>(name: string): T | undefined;
    /** Calls `fn` now and whenever the service comes or goes. */
    watch<T>(name: string, fn: (service: T | undefined) => void): Unsubscribe;
  };
  /** Changes how the user sees servers. Needs the permission `discord.write`. */
  readonly guilds: {
    /** Changes the notification settings of a server. */
    updateSettings(guildId: string, settings: GuildNotificationSettings): Promise<void>;
    /** Changes what members of a server may do, for example send the user a DM. */
    setPrivacy(guildId: string, privacy: Partial<GuildPrivacy>): Promise<void>;
    /** Marks channels as read, which can be DMs and groups too. */
    markRead(channelIds: string[]): Promise<void>;
  };
  /** The user's status. */
  readonly presence: {
    /** Calls `fn` when the status turns to idle and when it turns back. */
    onIdleChange(fn: (idle: boolean) => void): Unsubscribe;
    /** Turns the status back if it stayed idle because of the hook `presence.leaveIdle`. */
    leaveIdle(): void;
    /**
     * Shows an activity in the user's status, or removes it with null. Each extension can show one. It has the form
     * Discord expects from a client, with at least a name and a type. Needs the permission `discord.gateway`.
     */
    setActivity(activity: Record<string, unknown> | null): Promise<void>;
  };
  /** The user's voice call on this device. */
  readonly voice: {
    /** The channel of the call, or undefined. */
    getChannelId(): string | undefined;
    /** User IDs of the people who watch the user's stream, or undefined if the user doesn't stream. */
    getStreamViewers(): string[] | undefined;
    /** Joins a voice channel or a DM call. The promise resolves once the user is in it, and rejects if they have to confirm first and don't. */
    join(channelId: string): Promise<void>;
    leave(): void;
    setMuted(muted: boolean): void;
    setDeafened(deafened: boolean): void;
  };
  readonly device: {
    getSettings(): DeviceSettings;
    onSettingsChange(fn: (settings: DeviceSettings) => void): Unsubscribe;
  };
  /** Opens a channel, and scrolls to a message if you name one. */
  openChannel(target: { guildId?: string | null; channelId: string; messageId?: string }): void;
  /** Opens the full profile of a user. */
  openProfile(userId: string, guildId?: string): void;
  /** Opens an address of the client, for example "/channels/@me". */
  navigate(path: string): void;
  readonly ui: {
    addContextMenuItem<T extends ContextMenuTarget>(target: T, item: ContextMenuItem<ContextMenuTargets[T]>): Unsubscribe;
    addSlot<S extends SlotName>(slot: S, component: ComponentType<SlotProps[S]>, options?: { order?: number }): Unsubscribe;
    addSettingsSection(section: SettingsSection): Unsubscribe;
    addFriendsTab(tab: FriendsTab): Unsubscribe;
    /** Adds a tab to the expression picker, which opens from the message box. */
    addPickerTab(tab: PickerTab): Unsubscribe;
    /** Shows a dialog until it closes or the extension stops, and returns the function that closes it. */
    openModal(render: (close: () => void) => ReactNode): () => void;
    toast(message: string, options?: ToastOptions): void;
    /** Shows a notification of the operating system, if the user allows them. */
    notify(notice: Notice): Promise<void>;
    /** Opens pictures and videos in the media viewer, and returns the function that closes it. */
    openMedia(items: MediaItem[], index?: number): () => void;
  };
}

/** The default export of an extension's frontend. It runs once the backend is ready, and may return a cleanup function. */
export type Activate = (ctx: ExtensionContext) => void | Unsubscribe | Promise<void | Unsubscribe>;

/** Gives the default export of a frontend its type. */
export declare function defineExtension(activate: Activate): Activate;
