import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { parseMessage } from "@/markdown";
import { DiscordService } from "@/platform/native";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME } from "@/platform/mock/fixtures/users";
import { emit, type ClientMessage } from "@/stores";
import { useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import * as library from "@/views/expression/soundmoji";
import { EmojiSourceContext } from "../EmojiSourcePopout";
import { MessageAccessories } from "../accessories/MessageAccessories";
import { MessageContent } from "./MessageContent";
import { useMessageMarkup } from "./markup";
import { lookupSoundGuild, messageSound } from "./messageSounds";

const channel = { id: "10", type: 1 } as const;
const scope = { account: ME.id, authSession: null, generation: 1, channelId: channel.id };
const writer = new Writer(channel.id, null);
const sound = { guild_id: "20", sound_id: "30", name: "Ding", volume: 0.6 };
const token = "<sound:20:30>";
const escaped = "&lt;sound:20:30&gt;";
const metadata = { soundboard_sounds: [sound] };
const hash = murmurhash3("2026-03-soundmoji-rendering");

function enable() {
  emit("READY", { user: ME, guilds: [], apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[hash, 1]] } } } } });
  Object.assign(useExperimentStore.getInitialState(), useExperimentStore.getState());
}

afterEach(() => {
  vi.restoreAllMocks();
  emit("LOGOUT", null);
  Object.assign(useExperimentStore.getInitialState(), useExperimentStore.getState());
});

function Body({ message, compact }: { message: ClientMessage; compact: boolean }) {
  const markup = useMessageMarkup(message, channel);
  return <MessageContent message={message} channel={channel} compact={compact} animate={false} markup={markup} />;
}

function render(message: ClientMessage, compact = false) {
  return renderToStaticMarkup(<EmojiSourceContext value={scope}><Body message={message} compact={compact} /></EmojiSourceContext>);
}

test("rendering requires its own experiment, live chat scope, and matching message metadata, never a library hit", () => {
  const message = writer.say(1, "cleo", token, metadata);
  expect(render(message)).toContain(escaped);
  enable();
  const cached = vi.spyOn(library, "getSoundmoji").mockReturnValue(sound);
  expect(renderToStaticMarkup(<Body message={message} compact={false} />)).toContain(escaped);
  for (const sounds of [undefined, {}, [null], [{ ...sound, guild_id: "21" }], [{ ...sound, sound_id: "31" }],
    [{ ...sound, name: {} }], [{ ...sound, volume: Infinity }]]) {
    expect(render({ ...message, soundboard_sounds: sounds })).toContain(escaped);
  }
  expect(cached).not.toHaveBeenCalled();
});

test("matching sounds render as accessible local play controls without loading sound or source on render", () => {
  enable();
  const request = vi.spyOn(DiscordService, "request");
  const message = writer.say(1, "cleo", token, metadata);
  const jumbo = render(message);
  expect(jumbo).toContain("soundmojiJumbo");
  expect(jumbo).toMatch(/<button[^>]+aria-label="Play\s+Ding"[^>]+aria-pressed="false"/);
  expect(jumbo).toContain('aria-label="More Info"');
  expect(jumbo).toContain('aria-label="Control volume"');
  for (const html of [render(message, true), render({ ...message, content: `listen ${token}` })]) {
    expect(html).toContain("soundmojiInline");
    expect(html).not.toContain('aria-haspopup="dialog"');
  }
  expect(request).not.toHaveBeenCalled();
  expect(jumbo).not.toContain("<audio");
});

test("each forward renders only its own sound, not metadata from a sibling snapshot or the parent", () => {
  enable();
  const message = writer.say(1, "cleo", "", { message_reference: { type: 1 }, soundboard_sounds: [{ ...sound, name: "Parent" }],
    message_snapshots: [{ message: { content: token, ...metadata } }, { message: { content: token } }] });
  const html = renderToStaticMarkup(<EmojiSourceContext value={scope}>
    <MessageAccessories message={message} channel={channel} spoilerEmbeds={false} onStickerMenu={vi.fn()} />
  </EmojiSourceContext>);
  expect(html).toContain("soundmojiJumbo");
  expect(html).toContain("Ding");
  expect(html).not.toContain("Parent");
  expect(html).toContain(escaped);
});

test("only an eligible optimistic send by the current account can use the local library", () => {
  enable();
  const message = writer.say(1, ME, token);
  const pending: ClientMessage = { ...message, state: "SENDING", pendingSend: { nonce: message.id, content: token } };
  vi.spyOn(library, "getSoundmoji").mockReturnValue(sound);
  const allowed = vi.spyOn(library, "canInsertSoundmoji").mockReturnValue(true);
  expect(render(pending)).toContain("Ding");
  expect(render({ ...pending, pendingSend: undefined })).toContain(escaped);
  expect(render({ ...pending, author: { ...ME, id: "2" } })).toContain(escaped);
  expect(render(message)).toContain(escaped);
  allowed.mockReturnValue(false);
  expect(render(pending)).toContain(escaped);
});

test("default numeric sound IDs normalize safely and tags in code, escapes and link labels stay text", () => {
  const raw = "<sound:0:1>";
  const data = [{ sound_id: 1, name: "Bell", emoji_id: "../1", url: "https://example.com/unsafe" }];
  const resolveSound = vi.fn((guildId: string, id: string) => messageSound(data, guildId, id));
  expect(parseMessage(`\`${raw}\` [${raw}](https://example.com) \\${raw}`, { resolveSound })).toMatchObject([
    { type: "inlineCode", content: raw }, { type: "text" }, { type: "link", content: [{ type: "text", content: raw }] },
    { type: "text", content: ` ${raw}` },
  ]);
  expect(parseMessage(`\`\`\`\n${raw}\n\`\`\``, { resolveSound })[0].type).toBe("codeBlock");
  expect(resolveSound).not.toHaveBeenCalled();
  const valid = parseMessage(raw, { resolveSound })[0];
  expect(valid).toMatchObject({ type: "soundboard", jumboable: true, sound: { guild_id: "0", sound_id: "1", name: "Bell", volume: 1 } });
  expect(JSON.stringify(valid)).not.toContain("unsafe");
  expect(JSON.stringify(valid)).not.toContain("../1");
  const mixed = "<:a:123>".repeat(29) + raw;
  expect(parseMessage(mixed, { resolveSound }).at(-1)).toMatchObject({ type: "soundboard", jumboable: true });
  expect(parseMessage(mixed + raw, { resolveSound }).at(-1)).not.toHaveProperty("jumboable");
});

test("only the requested discoverable server can supply a source, and lost access invalidates a pending lookup", async () => {
  const guild = { id: "20", name: "Chimes", features: ["DISCOVERABLE"], icon: "../unsafe", approximate_presence_count: 7 };
  const request = vi.spyOn(DiscordService, "request");
  const controller = new AbortController();
  let current = true;
  const lookup = (item = sound) => lookupSoundGuild(item, controller.signal, () => current);
  expect(await lookup({ ...sound, guild_id: "0" })).toBeNull();
  expect(await lookup({ ...sound, sound_id: "../1" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  for (const body of [guild, { ...guild, id: "21" }, { ...guild, features: [] }, guild]) request.mockResolvedValueOnce({ status: 200, body });
  expect(await lookup()).toMatchObject({ id: "20", name: "Chimes", online: 7, icon: undefined });
  expect(request.mock.calls[0].slice(0, 2)).toEqual(["GET", "/soundboard-sounds/30/guild/20"]);
  expect(await lookup()).toBeNull();
  expect(await lookup()).toBeNull();
  const pending = lookup();
  current = false;
  expect(await pending).toBeNull();
  expect(await lookup()).toBeNull();
  expect(request).toHaveBeenCalledTimes(4);
});
