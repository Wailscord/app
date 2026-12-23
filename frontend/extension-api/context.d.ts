import type { ComponentType, ReactNode } from "react";
import type {
  Attachment, Channel, CurrentUser, Dispatch, Emoji, Guild, GuildScheduledEvent, Member, Message, Presence, Relationship, Role, SoundboardSound,
  StageInstance, Sticker, StickerItem, User,
} from "./discord";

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

/** A sticker. */
export interface StickerContext {
  sticker: StickerItem;
  /** The sticker's owning server, not necessarily the server where it was sent. */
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
  /** Drawn with a size in pixels. The icons in `@wailscord/api/icons` fit. */
  icon?: ComponentType<{ size?: number }>;
  danger?: boolean;
  /** Hidden when it returns false. */
  visible?: (ctx: C) => boolean;
  onSelect?: (ctx: C) => void;
  children?: ContextMenuItem<C>[];
}

/** Places in the UI that render extension components, with the props each passes. */
export interface SlotProps {
  /** Below a message's content and attachments. */
  "message.accessories": MessageContext;
  /** Inline in a message header after the timestamp. */
  "message.decorations": MessageContext;
  /** Buttons in the hover toolbar of a message. */
  "message.toolbar": MessageContext;
  /** Icon buttons in the chat header toolbar, before the search bar. */
  "channel.header.toolbar": ChannelContext;
  /** Sections at the end of the user profile popout and modal. */
  "user.profile.sections": UserContext;
  /** Icon buttons in the account panel next to mute, deafen and settings. */
  "account.panel.buttons": Record<string, never>;
  /** Buttons in the Application Test Mode notice. They mount again for each new authorization. */
  "testMode.actions": { application: TestModeApplication };
  /** Items at the end of the server header dropdown. */
  "guild.header.menu": GuildContext;
  /** Rendered once at the app root, for overlays and floating panels. */
  "app.overlays": Record<string, never>;
}

/** Name of a place in the UI. */
export type SlotName = keyof SlotProps;

/** A page in the settings. */
export interface SettingsSection {
  id: string;
  label: string;
  /** Group in the settings sidebar. Defaults to "extensions". */
  group?: "user" | "app" | "extensions";
  component: ComponentType;
}

/**
 * What the client knows about Discord. Reading never sends a request. In a component, read through
 * `useData` so that it renders again after a change.
 */
export interface DiscordData {
  /** A value that stays the same until the user signs out or in again. Undefined while signed out. */
  getLogin(): object | undefined;
  getCurrentUser(): CurrentUser | undefined;
  getUser(id: string): User | undefined;
  getGuilds(): Guild[];
  getGuild(id: string): Guild | undefined;
  getChannel(id: string): Channel | undefined;
  /** Channels and categories of a server. */
  getGuildChannels(guildId: string): Channel[];
  /** Active threads and forum posts under a channel. */
  getActiveThreads(guildId: string, parentId: string): Channel[];
  /** DMs and group DMs. */
  getPrivateChannels(): Channel[];
  getMember(guildId: string, userId: string): Member | undefined;
  getRole(guildId: string, roleId: string): Role | undefined;
  getEmojis(guildId: string): Emoji[];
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

/** An error Discord answered a request with. */
export interface DiscordError extends Error {
  /** HTTP status. */
  status: number;
  /** Discord's error code, or 0. */
  code: number;
}

/** Appearance and chat settings that stay on this device. */
export type DeviceSettings = Readonly<Record<string, string | number | boolean | null>>;

/** What an extension's frontend works with. Everything registered through it goes away when the extension stops. */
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
     * Sends a request to Discord's API. The path starts after `/api/v9`. GET needs the permission `discord.read`,
     * other methods need `discord.write`. It rejects with a `DiscordError` if Discord refuses.
     */
    request<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;
    /** Receives gateway events of one type, or of every type with "*". */
    on(type: string, fn: (dispatch: Dispatch) => void): Unsubscribe;
  };
  /** The settings from the manifest. */
  readonly settings: {
    get(): Record<string, unknown>;
    set(key: string, value: unknown): Promise<void>;
    onChange(fn: (settings: Record<string, unknown>) => void): Unsubscribe;
  };
  /** Values that stay after a restart. The backend sees the same ones. Needs the permission `storage`. */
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
  /** The user's voice call on this device. */
  readonly voice: {
    /** The channel of the call, or undefined. */
    getChannelId(): string | undefined;
    /** Joins a voice channel or a DM call. It resolves once the user is in it, and rejects if they have to confirm first and don't. */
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
  /** Opens an address of the client, for example "/channels/@me". */
  navigate(path: string): void;
  readonly ui: {
    addContextMenuItem<T extends ContextMenuTarget>(target: T, item: ContextMenuItem<ContextMenuTargets[T]>): Unsubscribe;
    addSlot<S extends SlotName>(slot: S, component: ComponentType<SlotProps[S]>, options?: { order?: number }): Unsubscribe;
    addSettingsSection(section: SettingsSection): Unsubscribe;
    /** Shows a dialog until it closes or the extension stops. Returns the function that closes it. */
    openModal(render: (close: () => void) => ReactNode): () => void;
    toast(message: string, options?: ToastOptions): void;
  };
}

/** The default export of an extension's frontend. It runs once the backend is ready, and may return a cleanup function. */
export type Activate = (ctx: ExtensionContext) => void | Unsubscribe | Promise<void | Unsubscribe>;

/** Gives the default export of a frontend its type. */
export declare function defineExtension(activate: Activate): Activate;
