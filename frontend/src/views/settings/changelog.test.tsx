import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { acceptSettingsPatch } from "@/stores/actions/settingsTestServer";
import { emit } from "@/stores/dispatcher";
import { mergeSettingsLocal, setting } from "@/stores/userSettings";
import { openChangelog, useChangelog } from "@/stores/changelog";
import { closeChangelog, loadChangelog } from "./changelog";
import { ChangelogContent } from "./ChangelogModal";

const service = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { updateUserSettings: service.update }, proxied: (url: string) => url }));

const get = vi.fn<typeof fetch>();
const config = { "91": { min_version: 700000 }, "89": { min_version: 676376, show_on_startup: true }, "90": { min_version: 619060 } };
const file = { changelog_id: "89", date: "2026-11-19", locale: "en-US", content: "New release" };
const urls = () => get.mock.calls.map(([url]) => new URL(String(url)).pathname);
function reply(...values: unknown[]) {
  for (const value of values) get.mockResolvedValueOnce(Response.json(value));
}
function ready(id = "1", lastReceivedChangelogId?: string) {
  emit("READY", { user: { id }, guilds: [], user_settings: { versions: { dataVersion: 1 }, userContent: { lastReceivedChangelogId } } });
}
function currentRequest() {
  const request = useChangelog.getState().request;
  if (!request) throw new Error("Missing changelog request");
  return request;
}
function load(locale = "en-US", signal = new AbortController().signal) {
  return loadChangelog(currentRequest(), 695694, locale, signal);
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  service.update.mockReset().mockImplementation(acceptSettingsPatch);
  vi.stubGlobal("fetch", get.mockReset());
  ready();
});
afterEach(() => { emit("LOGOUT", {}); vi.unstubAllGlobals(); });

test("uses the latest compatible build, validates the requested edition and falls back once", async () => {
  openChangelog();
  reply(config, { ...file, locale: "fr", changelog_id: "91" }, file);
  expect(await load("fr")).toMatchObject({ id: "89", body: file.content });
  expect(urls()).toEqual(["/changelogs/config_0.json", "/changelogs/0/89/fr.json", "/changelogs/0/89/en-US.json"]);
  expect(service.update).not.toHaveBeenCalled();
  reply(config, { ...file, locale: "fr", content: "Nouveautés" });
  expect(await load("fr")).toMatchObject({ body: "Nouveautés" });
  expect(urls().at(-1)).toBe("/changelogs/0/89/fr.json");
});

const older = { ...file, changelog_id: "90", date: "2026-10-22", content: "October edition" };

test("a dated link finds the published date, not the creation order, and leaves current release markers alone", async () => {
  openChangelog(older.date);
  reply(config, file, older, { ...older, locale: "fr", content: "Octobre" });
  const result = await load("fr");
  if (!result || typeof result === "string") throw new Error("Missing archived edition");
  expect(result).toMatchObject({ date: older.date, id: "90", body: "Octobre" });
  expect(urls()).toEqual(["/changelogs/config_0.json", "/changelogs/0/89/en-US.json", "/changelogs/0/90/en-US.json", "/changelogs/0/90/fr.json"]);
  expect(useChangelog.getState().latestId).toBe("89");
  closeChangelog(currentRequest(), result);
  expect(localStorage.getItem("wailscord:lastChangeLogDate:1")).toBeNull();
  expect(service.update).not.toHaveBeenCalled();
});

test("a dated release stops at an exact match and never substitutes another edition for a missing translation", async () => {
  openChangelog(file.date);
  reply(config, file, { ...file, locale: "ja", date: older.date, content: "Wrong date" });
  expect(await load("ja")).toMatchObject({ date: file.date, body: file.content });
  expect(urls()).toHaveLength(3);
  reply(config, file, null);
  expect(await load("ja")).toMatchObject({ date: file.date, body: file.content });
  openChangelog("2024-02-29");
  reply(config, file, older);
  expect(await load()).toBe("failed");
  reply({ "91": config[91] });
  expect(await load()).toBe("outdated");
  reply(config);
  expect(await loadChangelog(currentRequest(), NaN, "en-US", new AbortController().signal)).toBe("failed");
  expect(urls().at(-1)).toBe("/changelogs/config_0.json");
  expect(urls()).not.toContain("/changelogs/0/91/en-US.json");
  expect(service.update).not.toHaveBeenCalled();
});

test("a newer selector stops an in-flight edition search before the next page or translation", async () => {
  openChangelog(older.date);
  const stale = currentRequest();
  let finish!: (value: Response) => void;
  reply(config);
  get.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  const slow = load("de");
  await vi.waitFor(() => expect(urls().at(-1)).toBe("/changelogs/0/89/en-US.json"));
  openChangelog(file.date);
  reply(config, file);
  expect(await load()).toMatchObject({ date: file.date, id: "89" });
  finish(Response.json(file));
  expect(await slow).toBeNull();
  closeChangelog(stale, { id: "90", date: older.date, body: older.content });
  expect(currentRequest().date).toBe(file.date);
  expect(urls()).toHaveLength(4);
  expect(service.update).not.toHaveBeenCalled();
});

test("a missing translation and an invalid date fail without inventing a release or marking it read", async () => {
  openChangelog();
  reply(config);
  get.mockResolvedValueOnce(new Response(null, { status: 404 }));
  reply({ ...file, date: "2026-02-31" });
  expect(await load("ja")).toBe("failed");
  reply({ "91": config[91] }, {}, { "../91": config[89] });
  expect(await load()).toBe("outdated");
  expect(await load()).toBe("failed");
  expect(await load()).toBe("failed");
  expect(urls()).toHaveLength(6);
  expect(service.update).not.toHaveBeenCalled();
});

test("startup respects the server flag and the account's read marker, but manual review remains available", async () => {
  ready("1", "90");
  reply(config);
  expect(await load()).toBeNull();
  expect(useChangelog.getState().latestId).toBe("89");
  ready();
  reply({ "90": config[90] });
  expect(await load()).toBeNull();
  expect(urls()).toEqual(["/changelogs/config_0.json", "/changelogs/config_0.json"]);
  ready("1", "90");
  openChangelog();
  reply(config, file);
  const entry = await load();
  if (!entry || typeof entry === "string") throw new Error("Missing release");
  closeChangelog(currentRequest(), entry);
  expect(service.update).not.toHaveBeenCalled();
  expect(setting("userContent", "lastReceivedChangelogId")).toBe("90");
});

test("first startup establishes a per-account baseline; a newer release waits for dismissal", async () => {
  reply(config, file);
  expect(await load()).toBeNull();
  await vi.waitFor(() => expect(setting("userContent", "lastReceivedChangelogId")).toBe("89"));
  const next = { ...file, date: "2026-12-01", changelog_id: "101" };
  const newer = { "101": config[89] };
  ready("1", "89");
  reply(newer, next);
  const entry = await load();
  if (!entry || typeof entry === "string") throw new Error("New release did not open");
  expect(service.update).toHaveBeenCalledTimes(1);
  const request = currentRequest();
  closeChangelog(request, entry);
  closeChangelog(request, entry);
  await vi.waitFor(() => expect(setting("userContent", "lastReceivedChangelogId")).toBe("101"));
  expect(service.update).toHaveBeenCalledTimes(2);
  ready("2", "89");
  reply(newer, next);
  expect(await load()).toBeNull();
  await vi.waitFor(() => expect(service.update).toHaveBeenLastCalledWith("2", { userContent: { lastReceivedChangelogId: "101" } }));
});

test("cancellation, identical reconnects and late close callbacks cannot acknowledge a replacement session", async () => {
  const cancel = new AbortController();
  reply(config);
  const pending = load("de", cancel.signal);
  cancel.abort();
  expect(await pending).toBeNull();
  expect(urls()).toEqual(["/changelogs/config_0.json"]);
  openChangelog();
  const stale = currentRequest();
  reply(config, file);
  const entry = await load();
  if (!entry || typeof entry === "string") throw new Error("Missing release");
  ready();
  closeChangelog(stale, entry);
  expect(useChangelog.getState().request?.manual).toBe(false);
  reply(config);
  const reconnect = load();
  ready();
  expect(await reconnect).toBeNull();
  expect(useChangelog.getState().latestId).toBeNull();
  expect(service.update).not.toHaveBeenCalled();
});

test("CDN assets and valid YouTube IDs are the only playable headers", async () => {
  openChangelog();
  const render = async (asset_type: number, asset: string) => {
    reply(config, { ...file, asset_type, asset });
    const entry = await load();
    if (!entry || typeof entry === "string") throw new Error("Missing release");
    return renderToStaticMarkup(<ChangelogContent entry={entry} close={vi.fn()} />);
  };
  const player = await render(0, "jfKfPfyJRdk");
  expect(player).toContain("videoEmbedPoster");
  expect(player).not.toMatch(/youtube\.com|ytimg\.com|<iframe|<video/);
  expect(await render(0, "jfKfPfyJRdk&x=1")).not.toContain("videoEmbedPoster");
  expect(await render(1, "https://cdn.discordapp.com.evil.example/cover.png")).not.toContain("evil.example");
  expect(await render(1, "https://cdn.discordapp.com/attachments/42/43/notes.png?hm=12%2F34")).toContain("notes.png?hm=12%2F34");
});

test("formatted text, safe CTAs and constrained GIF previews do not enable arbitrary inline media or classes", () => {
  mergeSettingsLocal({ textAndImages: { gifAutoPlay: false } });
  const body = '**More** {improved marginTop arbitrary}\n=========\n\n[Try it](/activities/42) [Ignore](javascript:alert(1))\n\nBefore ![cat](https://cdn.discordapp.com/attachments/1/2/cat.gif?hm=ok "1200x600") after\n\n![bad](https://evil.example/attachments/1/2/pixel.png)\n\n> ![ignored](https://cdn.discordapp.com/attachments/1/2/nested.png)';
  const html = renderToStaticMarkup(<ChangelogContent entry={{ id: "89", date: file.date, body }} close={vi.fn()} />);
  expect(html).toContain("<strong>More</strong>");
  expect(html).toContain("https://discord.com/activities/42");
  expect(html).toContain("media.discordapp.net/attachments/1/2/cat.gif?hm=ok&amp;format=webp");
  expect(html).toMatch(/width="432" height="216"/);
  expect(html).toContain("Before");
  expect(html).toContain("after");
  expect(html).not.toMatch(/arbitrary|javascript:|evil\.example|nested\.png/);
});
