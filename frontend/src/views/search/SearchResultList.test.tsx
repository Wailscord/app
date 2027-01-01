import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import { file, image, reaction, replyTo, Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { dispatch, emit, getChannel, useGuildStore } from "@/stores";
import { useExperimentStore } from "@/stores/experiments";
import { watchPageEdits } from "@/stores/pageEdits";
import { setSpoilerAgreement } from "@/stores/channelAccess";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { MessageAccessories } from "@/views/chat/accessories/MessageAccessories";
import { MessageFlags } from "@/views/chat/constants";
import { murmurhash3 } from "@/utils/murmurhash";
import { useLocalPrefs } from "@/views/settings/prefs";
import * as streamerMode from "@/views/settings/streamerMode";
import { searchHighlighter } from "./highlight";
import { SearchResultList } from "./SearchResultList";

beforeEach(() => {
  emit("READY", { user: ME, guilds: [{ id: "5", owner_id: U.nova.id, roles: [{ id: "5", permissions: "66560" }],
    members: [{ user: ME, roles: [] }], channels: [
      { id: "50", type: ChannelType.GUILD_TEXT, name: "news" },
      { id: "51", type: ChannelType.GUILD_TEXT, name: "help" },
      { id: "52", type: ChannelType.GUILD_TEXT, name: "staff", permission_overwrites: [{ id: "5", type: 0, deny: "65536" }] },
    ],
  }] });
  emit("RELATIONSHIP_ADD", { id: U.dax.id, type: 2 });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: U.iris.id });
});
afterEach(() => {
  vi.restoreAllMocks();
  emit("LOGOUT", null);
});

function render(hits: Message[], content?: string) {
  return renderToStaticMarkup(<SearchResultList hits={hits} search={{ scope: "guild", id: "5" }} total={49} offset={25}
    highlightText={searchHighlighter(content)} jump={vi.fn()} />);
}

test("official status is guild- and message-scoped, not inherited from the author or a reply", () => {
  const hash = murmurhash3("2026-03_guild_official_messages");
  const prefs = useLocalPrefs.getInitialState();
  const saved = prefs.officialMessageStyle;
  const stores = [useExperimentStore, useGuildStore];
  onTestFinished(() => {
    prefs.officialMessageStyle = saved;
    for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  });
  const setup = (verified: boolean, enabled: boolean) => {
    emit("READY", { user: ME, apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[hash, 0, 8]] } } } },
      guilds: [{ id: "5", owner_id: ME.id, features: verified ? ["VERIFIED"] : [], experiments: { assignments: [[hash, enabled ? 1 : 0]] },
        channels: [{ id: "50", type: ChannelType.GUILD_TEXT, name: "news" }], roles: [{ id: "5", permissions: "66560" }], members: [{ user: ME, roles: [] }] }] });
    for (const store of stores) Object.assign(store.getInitialState(), store.getState());
    const channel = getChannel("50");
    assert(channel);
    return channel;
  };
  const w = new Writer("50", null);
  const post = w.say(1, "ada", "News from the team", { flags: MessageFlags.IS_GUILD_OFFICIAL });
  let channel = setup(false, true);
  const preview = (message = post) => renderToStaticMarkup(<MessagePreview message={message} channel={channel} />);
  expect(preview()).not.toContain("guildOfficialMessage");
  channel = setup(true, false);
  expect(preview()).not.toContain("guildOfficialMessage");
  channel = setup(true, true);
  prefs.officialMessageStyle = "default";
  expect(preview()).toContain("--custom-guild-official-message:#3498db");
  expect(preview()).toContain("--custom-guild-official-message-alpha:0.16");
  expect(preview({ ...post, guild_id: "8" })).not.toContain("Official message");
  expect(preview({ ...post, state: "SENDING" })).not.toContain("Official message");
  expect(preview(w.say(0, "ada", "Official", replyTo(post)))).not.toContain("guildOfficialMessage");
  prefs.officialMessageStyle = "no_gradient";
  expect(preview()).toContain("--custom-guild-official-message-dither-opacity:0");
  prefs.officialMessageStyle = "no_text_color";
  expect(preview()).toContain("--custom-guild-official-message-text:var(--text-default)");
  prefs.officialMessageStyle = "hidden";
  const unstyled = preview();
  expect(unstyled).toContain("News from the team");
  expect(unstyled).toContain('aria-description="Official message"');
  expect(unstyled).not.toContain("guildOfficialMessage");
});

test("rehiding a spoiler channel removes its search hits and media previews", () => {
  const w = new Writer("50", null);
  const message = w.say(1, "ada", "The winter finale has a secret ending", { attachments: [
    image("finale.png", 640, 480),
  ] });
  emit("CHANNEL_UPDATE", { id: "50", flags: 2097152 });
  expect(render(w.out)).not.toContain("secret ending");
  const channel = getChannel("50");
  assert.isDefined(channel);
  const preview = () => renderToStaticMarkup(<MessagePreview message={message} channel={channel} rich />);
  expect(preview()).not.toContain("finale.png");
  setSpoilerAgreement("50", true);
  expect(render(w.out)).toContain("secret ending");
  expect(preview()).toContain("finale.png");
  setSpoilerAgreement("50", false);
  expect(render(w.out)).not.toContain("secret ending");
  expect(preview()).not.toContain("finale.png");
});

test("only the official release DM can render changelog headings and inline attachments", () => {
  const author = { ...U.system, id: "1232523165893132288" };
  emit("CHANNEL_CREATE", { id: "81", type: ChannelType.DM, recipients: [author], recipient_ids: [author.id] });
  const dm = getChannel("81");
  assert.isDefined(dm);
  const w = new Writer(dm.id, null);
  const release = w.system(1, author, 47, "Bookmarks {added}\n=======\n\n![example](https://cdn.discordapp.com/attachments/42/43/demo.png)\n\n[Visit](https://discord.com/users/123)");
  const preview = (message: Message) => renderToStaticMarkup(<MessagePreview message={message} channel={dm} rich />);
  const html = preview(release);
  expect(html).toContain("changelogTitle");
  expect(html).toContain('alt="example"');
  expect(html).toContain('href="https://discord.com/users/123"');
  expect(html).not.toContain("{added}");
  for (const change of [{ type: 0 }, { author: U.pingu }, { webhook_id: "23" }]) {
    expect(preview({ ...release, ...change })).not.toMatch(/changelogTitle|changelogInlineImage/);
  }
  emit("RELATIONSHIP_ADD", { id: author.id, type: 2 });
  expect(preview(release)).not.toMatch(/demo\.png|Bookmarks/);
});

test("search highlights inflections and whole words in formatted text without rewriting links or code blocks", () => {
  const w = new Writer("50", null);
  w.say(3, "ada", "**Running** the runner, `runs` and [run](https://example.org/run)\n```\nrun\n```");
  w.say(2, "nova", "- skies\n- SKY\n- skylight");
  const list = render(w.out, "the Run sky and news");
  const matches = [...list.matchAll(/<span class="highlight">(\w+)<\/span>/g)].map((m) => m[1]);
  expect(matches).toEqual(["news", "Running", "runs", "run", "skies", "SKY"]);
  expect(list).toContain('<strong><span class="highlight">Running</span></strong>');
  expect(list).toContain('<code class="inline"><span class="highlight">runs</span></code>');
  expect(list).toContain('href="https://example.org/run"');
  expect(list).toContain('<code class="hljs">run</code>');
  expect(render(w.out, "the and in")).not.toContain('class="highlight"');
  expect(render(w.out)).not.toContain('class="highlight"');
});

test("highlighting cannot expose hidden hits, spoilers or invite codes in Streamer Mode", () => {
  vi.spyOn(streamerMode, "hideInstantInvites").mockReturnValue(true);
  const w = new Writer("50", null);
  w.say(3, "ada", "||release|| `discord.gg/privatecode` https://discord.gg/privatecode");
  w.say(2, "dax", "release embargo");
  const list = render(w.out, "release privatecode embargo");
  expect(list).not.toMatch(/privatecode|embargo/);
  expect(list).toContain('<code class="inline">[Invite link]</code>');
  expect(list).toMatch(/spoilerContent hidden.*aria-hidden="true".*<span class="highlight">release<\/span>/);
});

test("rich search hits show media, embed fields and forwarded content with highlights, spoilers only blurred and no sensitive or blocked media", () => {
  const w = new Writer("50", null);
  w.say(6, "ada", "Photos", { attachments: [
    image("river.jpg", 640, 480), image("SPOILER_lake.png", 640, 480), image("sensitive.png", 200, 200, { flags: 16 }),
  ] });
  w.say(5, "nova", "", { embeds: [{ type: "rich", title: "River trip", fields: [{ name: "Where", value: "By the river" }] }] });
  w.say(4, "ada", "", { message_snapshots: [{ message: { content: "**River** crossing", attachments: [image("ford.png", 320, 240)] } }] });
  w.say(3, "dax", "", { attachments: [image("blocked.png", 400, 400)] });
  w.say(2, "nova", "", { channel_id: "52", attachments: [image("staff.png", 400, 400)] });
  const list = render(w.out, "river");
  expect(list).toContain('alt="river.jpg"');
  expect(list).toContain('alt="ford.png"');
  expect(list).toContain('By the <span class="highlight">river</span>');
  expect(list).toContain('<strong><span class="highlight">River</span></strong>');
  expect(list).toMatch(/<img class="obscuredMedia"[^>]*SPOILER_lake\.png[^>]*alt=""/);
  expect(list).not.toContain('alt="SPOILER_lake.png"');
  expect(list).not.toMatch(/sensitive\.png|blocked\.png|staff\.png/);
  expect(list.match(/class="obscureWarning/g)).toHaveLength(2);
});

test("component embeds render nested Markdown, not interaction payloads or internal preview fields", () => {
  const w = new Writer("50", null);
  const components = [{ type: 17, components: [
    { type: 9, components: [{ type: 10, content: "Meet at **noon**" }], accessory: { type: 2, custom_id: "private", label: "Accept" } },
    { type: 17, spoiler: true, components: [{ type: 10, content: "blurred" }] },
  ] }];
  const card = { type: "components", title: "private", components };
  const row = w.say(2, "pingu", "", { embeds: [card, { type: "safety_system_notification", title: "private" },
    { type: "article", title: "Visible article", fields: [{ name: "private", value: "private" }] }] });
  const html = render([row]);
  expect(html).toContain("Meet at <strong>noon</strong>");
  expect(html).toContain("Visible article");
  expect(html).toContain("Accept");
  expect(html).toMatch(/class="obscuredContent" inert="">.*blurred/);
  expect(html).not.toContain("private");
  const channel = getChannel("50");
  assert.isDefined(channel);
  expect(renderToStaticMarkup(<MessagePreview message={row} channel={channel} />)).not.toContain("private");
  for (const flags of [4, 32768]) expect(render([{ ...row, flags }])).not.toMatch(/noon|Visible article|Accept/);
  for (const flags of [16, 64, 128]) {
    const warning = render([{ ...row, embeds: [{ ...card, flags }] }]);
    expect(warning).toContain("sensitiveWarning");
    expect(warning).not.toMatch(/noon|Accept|private/);
  }
});

test("audio file and voice-note previews retain separate controls from embedded tracks", () => {
  const w = new Writer("50", null);
  const track = file("music.ogg", "https://cdn.discordapp.com/attachments/1/2/music.ogg", 2000, "audio/ogg");
  const music = w.say(2, "lena", "", { attachments: [track] });
  const voice = { ...track, waveform: "AQMC", duration_secs: 1.5 };
  const note = w.say(1, "lena", "", { flags: 1 << 13, attachments: [voice] });
  expect(render([music])).toMatch(/audioMetadata[^]*music\.ogg[^]*aria-label="Play"/);
  const preview = render([note]);
  expect(preview).toContain('aria-label="Play voice message"');
  expect(preview).toMatch(/role="slider"[^>]*aria-label="Playback progress"[^>]*aria-valuemax="1.5"/);
});

test("only live, visible full cards and embedded layouts have a remove button", () => {
  const channel = getChannel("50");
  assert.isDefined(channel);
  const message = new Writer("50", null).say(1, ME, "Two links", { embeds: [
    { type: "rich", title: "First" }, { type: "components", components: [{ type: 10, content: "Second" }] },
    { type: "image", image: { url: "https://cdn.discordapp.com/attachments/42/43/photo.jpg" } },
    { type: "rich", flags: 16, title: "Private" },
  ] });
  const live = (isEditing: boolean) => renderToStaticMarkup(<MessageAccessories channel={channel} message={message} isEditing={isEditing} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
  expect(live(false).match(/aria-label="Remove all embeds"/g)).toHaveLength(2);
  expect(live(true)).not.toContain("Remove all embeds");
  expect(render([message])).not.toContain("Remove all embeds");
});

test("only the author of a live message can edit files, and image-only messages never lose their last file", () => {
  const channel = getChannel("50");
  assert.isDefined(channel);
  const photo = image("garden.png", 430, 200);
  const only = new Writer("50", null).say(2, ME, "", { attachments: [photo] });
  const live = (message: Message) => renderToStaticMarkup(<MessageAccessories channel={channel} message={message} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
  expect(live(only)).toContain("Modify Attachment");
  expect(live(only)).not.toContain("Remove Message Attachment");
  expect(live({ ...only, content: "caption" })).toContain("Remove Message Attachment");
  expect(live({ ...only, attachments: [photo, file("work.zip", "archive", 65, "application/zip")] }).match(/Remove Message Attachment/g)).toHaveLength(2);
  for (const html of [render([only]), live({ ...only, author: U.ada }), live({ ...only, flags: MessageFlags.EPHEMERAL }),
    live({ ...only, attachments: [{ ...photo, flags: 16 }] }), live({ ...only, attachments: [{ ...photo, filename: "SPOILER_foo.png" }] }),
    live({ ...only, attachments: [file("clip.mp4", "movie", 200, "video/mp4", { flags: 1, width: 320, height: 200 })] }),
    live({ ...only, attachments: [], message_snapshots: [{ message: { content: "Forward", attachments: [photo] } }] })]) {
    expect(html).not.toMatch(/Modify Attachment|Remove Message Attachment/);
  }
});

test("links inside spoilers conceal the embed, not inline code or other formatted text", () => {
  const w = new Writer("50", null);
  w.say(6, "ada", "||https://example.org/photo||", { embeds: [{ type: "image", image: { url: "https://example.org/concealed.jpg" } }] });
  w.say(5, "ada", "- **||[secret](https://example.org/hide)||**", { embeds: [{ type: "rich", title: "hidden preview" }] });
  w.say(4, "ada", "`||https://example.org/plain||`", { embeds: [{ type: "rich", title: "ordinary preview" }] });
  w.say(3, "ada", "||unrelated|| https://example.org", { embeds: [{ type: "rich", title: "visible preview" }] });
  w.say(2, "ada", "", { flags: MessageFlags.SUPPRESS_EMBEDS, embeds: [{ type: "rich", title: "suppressed" }] });
  w.say(1, "ada", "", { embeds: [{ type: "rich", url: "https://discord.gg/hiddeninvite", title: "join us" }] });
  vi.spyOn(streamerMode, "hideInstantInvites").mockReturnValue(true);
  const list = render(w.out);
  expect(list).not.toMatch(/concealed\.jpg|hidden preview|suppressed|hiddeninvite|join us/);
  expect(list).toContain("ordinary preview");
  expect(list).toContain("visible preview");
});

test("channels with download options disabled still show the filename without a save or open link", () => {
  const hit = new Writer("50", null).say(1, "ada", "", { attachments: [file("notes.zip", "https://example.org/private-file", 100, "application/zip")] });
  expect(render([hit])).toContain('class="downloadButton"');
  emit("CHANNEL_UPDATE", { id: hit.channel_id, flags: 1 << 15 });
  const preview = render([hit]);
  expect(preview).toContain("notes.zip");
  expect(preview).not.toMatch(/private-file|downloadButton/);
});

test("search reactions follow the active page through a local click, echo, edit and removal", () => {
  const initial = reaction({ id: "77", name: "wave" }, 3);
  const hit = new Writer("50", null).say(1, "ada", "before", { reactions: [initial] });
  const edits = watchPageEdits((id) => id === "50");
  onTestFinished(edits.stop);
  let page: Message[] = [];
  edits.follow([hit], (rows) => { page = rows; });
  const event = { channel_id: hit.channel_id, message_id: hit.id, emoji: initial.emoji, user_id: ME.id };
  emit("MESSAGE_REACTION_ADD", { ...event, channel_id: "51" });
  expect(page[0].reactions?.[0].count).toBe(3);
  emit("MESSAGE_REACTION_ADD", event);
  emit("MESSAGE_REACTION_ADD", event);
  emit("MESSAGE_UPDATE", { channel_id: hit.channel_id, id: hit.id, content: "updated" });
  expect(page[0].content).toBe("updated");
  expect(page[0].reactions?.[0]).toMatchObject({ count: 4, me: true });
  emit("MESSAGE_REACTION_REMOVE_ALL", event);
  expect(page[0].reactions).toEqual([]);
});

test("edits that beat search update the hit and its quoted text, but cannot undo a deletion", () => {
  const w = new Writer("50", null);
  const target = w.say(4, "ada", "outdated");
  const reply = w.say(3, "nova", "response", replyTo(target));
  const removed = w.say(2, "juno", "deleted");
  const edits = watchPageEdits((id) => id === "50");
  onTestFinished(edits.stop);
  const key = { channel_id: "50", id: target.id };
  dispatch({ s: 1, t: "MESSAGE_UPDATE", d: { ...key, content: "corrected" } });
  dispatch({ s: 2, t: "MESSAGE_UPDATE", d: { ...key, pinned: true } });
  dispatch({ s: 3, t: "MESSAGE_DELETE", d: { ...key, id: removed.id } });
  dispatch({ s: 4, t: "MESSAGE_UPDATE", d: { ...removed, content: "stale echo" } });
  dispatch({ s: 5, t: "RECENT_MENTION_DELETE", d: { id: reply.id } });
  let page: Message[] = [];
  edits.follow(w.out, (rows) => { page = rows; });
  expect(page.map((hit) => hit.id)).toEqual([target.id, reply.id]);
  expect(page[0]).toMatchObject({ content: "corrected", pinned: true });
  expect(page[1].referenced_message?.content).toBe("corrected");
  expect(render(page, "corrected")).not.toMatch(/outdated|stale echo/);
  emit("MESSAGE_DELETE", key);
  emit("MESSAGE_UPDATE", { ...reply, content: "new response" });
  expect(page).toMatchObject([{ content: "new response", referenced_message: null }]);
  expect(render(page)).not.toMatch(/corrected|outdated/);
});

test("open results track local edits, suspension and bulk deletion only for the current page", () => {
  const w = new Writer("50", null);
  const first = w.say(5, "ada", "first draft");
  const second = w.say(4, "nova", "second draft");
  const last = w.say(3, "juno", "last draft");
  const edits = watchPageEdits((id) => id === "50");
  onTestFinished(edits.stop);
  let page: Message[] = [];
  edits.follow(w.out, (rows) => { page = rows; });
  const key = { channel_id: "50", id: first.id };
  emit("MESSAGE_DELETE_BULK", { channel_id: "51", ids: [first.id, second.id] });
  emit("MESSAGE_UPDATE", { ...key, id: "987", content: "unrelated" });
  emit("RECENT_MENTION_DELETE", key);
  expect(page.map((hit) => hit.content)).toEqual(["first draft", "second draft", "last draft"]);
  emit("MESSAGE_UPDATE", { ...key, content: "new title" });
  expect(render(page, "title")).toContain('new <span class="highlight">title</span>');
  emit("MESSAGE_UPDATE", { ...key, flags: MessageFlags.HIDDEN_SUSPENDED_USER });
  expect(render(page)).not.toContain("new title");
  emit("MESSAGE_UPDATE", { ...key, id: last.id, flags: MessageFlags.EPHEMERAL });
  expect(page.map((hit) => hit.id)).toEqual([first.id, second.id]);
  emit("MESSAGE_DELETE_BULK", { channel_id: "50", ids: [first.id, second.id] });
  expect(page).toEqual([]);
});

test.each(["close", "logout", "reconnect"])("a search page stops receiving edits after %s", (end) => {
  const hit = new Writer("50", null).say(1, "ada", "before");
  const edits = watchPageEdits((id) => id === "50");
  onTestFinished(edits.stop);
  let page: Message[] = [];
  edits.follow([hit], (rows) => { page = rows; });
  if (end === "close") edits.stop();
  else if (end === "logout") emit("LOGOUT", null);
  else emit("READY", { user: ME, guilds: [] });
  emit("MESSAGE_UPDATE", { ...hit, content: "after" });
  emit("MESSAGE_REACTION_ADD", { channel_id: hit.channel_id, message_id: hit.id, user_id: ME.id, emoji: { name: "wave", id: "77" } });
  expect(page[0].content).toBe("before");
  expect(page[0].reactions).toEqual(hit.reactions);
});

test("search groups adjacent matches after filtering and never counts channels without history access", () => {
  const w = new Writer("50", null);
  w.say(6, "ada", "first");
  w.say(5, "dax", "blocked result", { channel_id: "51" });
  w.say(4, "iris", "not authorized", { channel_id: "52" });
  w.say(3, "juno", "second");
  w.say(2, "milo", "third", { channel_id: "51" });
  w.say(1, "nova", "fourth");
  const list = render(w.out);
  expect(list).not.toMatch(/blocked result|not authorized|staff/);
  expect(list).toContain("1 result from users you’ve blocked");
  expect(list).not.toContain("ignored");
  expect(list.match(/aria-label="news"/g)).toHaveLength(2);
  expect(list).toMatch(/first.*second.*help.*third.*news.*fourth/);
  expect(list).toContain('aria-posinset="29"');
  emit("RELATIONSHIP_REMOVE", { id: U.dax.id });
  expect(render(w.out)).toContain("blocked result");
  emit("CHANNEL_DELETE", { id: "51", guild_id: "5" });
  expect(render(w.out)).not.toMatch(/blocked result|third/);
});

test("channel results name only visible categories from the same server", () => {
  const hit = new Writer("50", null).say(1, "ada", "meeting time");
  emit("CHANNEL_CREATE", { id: "53", guild_id: "5", type: ChannelType.GUILD_CATEGORY, name: "Updates" });
  emit("CHANNEL_UPDATE", { id: "50", parent_id: "53" });
  expect(render([hit])).toContain('aria-label="news, Updates"');
  emit("CHANNEL_UPDATE", { id: "53", permission_overwrites: [{ id: "5", type: 0, deny: "1024", allow: "0" }] });
  const restricted = render([hit]);
  expect(restricted).not.toContain("Updates");
  expect(restricted).toContain("meeting time");
  emit("CHANNEL_CREATE", { id: "54", guild_id: "6", type: ChannelType.GUILD_CATEGORY, name: "Unrelated" });
  emit("CHANNEL_UPDATE", { id: "50", parent_id: "54" });
  expect(render([hit])).not.toContain("Unrelated");
});

test("thread results follow parent renames and disappear when the parent becomes inaccessible", () => {
  emit("THREAD_CREATE", { id: "55", guild_id: "5", type: ChannelType.PUBLIC_THREAD, parent_id: "51", name: "Setup" });
  const hit = new Writer("55", null).say(1, "ada", "configure the client");
  expect(render([hit])).toContain('aria-label="Setup, help"');
  emit("CHANNEL_UPDATE", { id: "51", name: "support" });
  expect(render([hit])).toContain('aria-label="Setup, support"');
  emit("CHANNEL_UPDATE", { id: "51", permission_overwrites: [{ id: "5", type: 0, deny: "1024", allow: "0" }] });
  expect(render([hit])).not.toMatch(/Setup|support|configure the client/);
});

test("a page containing only restricted users has a single notice, not an empty result or message previews", () => {
  const w = new Writer("50", null);
  w.say(2, "dax", "blocked result");
  w.say(1, "nova", "private invocation", { interaction_metadata: { user: U.iris } });
  const list = render(w.out);
  expect(list).toContain("2 messages from users you’ve blocked and ignored");
  expect(list).not.toMatch(/blocked result|private invocation|No Results|Jump|news/);
  emit("RELATIONSHIP_REMOVE", { id: U.dax.id });
  expect(render(w.out)).toContain("1 result from users you’ve ignored");
});

test("revealing a result never overrides suspended content or channel permission and leaves ordinary previews closed", () => {
  const channel = getChannel("50");
  if (!channel) throw new Error("Missing test channel");
  const hit = new Writer(channel.id, null).say(3, "dax", "private result");
  const preview = (message: Message) => renderToStaticMarkup(<MessagePreview message={message} channel={channel} revealSearchHit />);
  expect(renderToStaticMarkup(<MessagePreview message={hit} channel={channel} />)).not.toContain("private result");
  expect(preview(hit)).toContain("private result");
  expect(preview({ ...hit, flags: MessageFlags.HIDDEN_SUSPENDED_USER })).not.toContain("private result");
  expect(preview({ ...hit, message_snapshots: [{ message: { flags: MessageFlags.HIDDEN_SUSPENDED_USER } }] })).not.toContain("private result");
  emit("CHANNEL_DELETE", { id: "50", guild_id: "5" });
  expect(preview(hit)).not.toContain("private result");
});
