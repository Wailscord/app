import type { CatalogEntry, ExtensionFlag, ExtensionInfo } from "../../types";
import messageLength from "../../../../examples/message-length/manifest.json";

type Fixture = Pick<ExtensionInfo, "manifest"> & Partial<ExtensionInfo>;

const fixture = (info: Fixture): ExtensionInfo => ({ enabled: false, status: "disabled", dependencies: [], dependents: [], settings: {}, size: 52_000, ...info });

export const extensions: ExtensionInfo[] = [
  fixture({
    manifest: messageLength,
    frontendUrl: new URL("../../../../examples/message-length/frontend.mjs", import.meta.url).href,
    enabled: true,
    status: "running",
  }),
  fixture({
    manifest: { api: 1, id: "language-data", name: "Language Data", version: "1.0.0", description: "Word lists for other extensions.", author: "Example", provides: ["language-data.words"] },
    dependents: ["translator"],
  }),
  fixture({
    manifest: {
      api: 1,
      id: "translator",
      name: "Translator",
      version: "1.0.0",
      description: "Translates messages when you ask for it.",
      author: "Example",
      permissions: ["discord.read", "network"],
      requires: [{ id: "language-data", version: "^1.0.0" }],
      settings: [
        { key: "automatic", label: "Translate automatically", type: "bool", default: false },
        { key: "prefix", label: "Message prefix", type: "string", default: "Translated" },
        { key: "limit", label: "Maximum message length", type: "number", default: 2000 },
        { key: "language", label: "Target language", type: "select", default: "en", options: [{ value: "en", label: "English" }, { value: "fr", label: "French" }, { value: "ja", label: "Japanese" }] },
        { key: "api_key", label: "API key", type: "secret", default: "" },
      ],
    },
    repo: "example/translator",
    dependencies: [{ id: "language-data", version: "^1.0.0", installed: true, enabled: false, running: false, versionMatches: true, reason: "disabled" }],
    settings: { automatic: false, prefix: "Translated", limit: 2000, language: "en", api_key: "" },
  }),
  fixture({
    manifest: { api: 1, id: "reminders", name: "Reminders", version: "1.0.0", description: "Reminds you of a message later.", author: "Wailscord", permissions: ["storage"] },
    repo: "Wailscord/extensions",
    enabled: true,
    status: "running",
  }),
];

const collected = (id: string, name: string, description: string, manifest: Partial<CatalogEntry["manifest"]> = {}): CatalogEntry => ({
  repo: "Wailscord/extensions", path: `extensions/${id}`, stars: 31, featured: true, size: 24_000,
  manifest: { api: 1, id, name, version: "1.0.0", author: "Wailscord", description, ...manifest },
});

export const catalog: CatalogEntry[] = [
  {
    repo: "Wailscord/debug-extension", stars: 12, featured: true, size: 3_400_000,
    manifest: { api: 1, id: "debug", name: "Debug", version: "1.0.0", author: "Wailscord", description: "Shows IDs, creation times, raw JSON and permissions of anything in the client.", permissions: ["discord.read", "events"] },
  },
  {
    repo: "Wailscord/mcp-extension", stars: 20, featured: true, size: 9_800_000,
    manifest: { api: 1, id: "mcp", name: "MCP Server", version: "1.0.0", author: "Wailscord", description: "Lets AI agents use the client with permissions you choose.", permissions: ["discord.read", "discord.write", "discord.gateway", "events", "tools"] },
  },
  collected("bookmarks", "Bookmarks", "Keeps messages in a list you can search.", { permissions: ["discord.read", "storage"] }),
  collected("character-count", "Character Count", "Shows how long your message is."),
  collected("date-store", "Date Store", "Keeps dates for other extensions.", { provides: ["date-store.dates"], permissions: ["storage"] }),
  collected("image-zoom", "Image Zoom", "Zooms into images with the mouse wheel."),
  collected("quick-replies", "Quick Replies", "Sends texts you saved.", { permissions: ["discord.write", "storage"] }),
  collected("reminders", "Reminders", "Reminds you of a message later.", { version: "1.1.0", permissions: ["storage", "events"], requires: [{ id: "date-store", version: "^1.0.0" }] }),
  collected("silent-typing", "Silent Typing", "Hides that you are typing."),
  {
    repo: "example/translator", stars: 48, featured: false, size: 1_200_000,
    manifest: { api: 1, id: "translator", name: "Translator", version: "1.2.0", author: "Example", description: "Translates messages when you ask for it.", permissions: ["discord.read", "network", "storage"] },
  },
  {
    repo: "example/clock", stars: 3, featured: false, size: 18_000,
    manifest: { api: 1, id: "clock", name: "Clock", version: "0.3.1", description: "Shows the local time in profiles." },
  },
  {
    repo: "example/tray-tools", stars: 1, featured: false, problem: "Doesn't support this system.",
    manifest: { api: 1, id: "tray-tools", name: "Tray Tools", version: "2.0.0", platforms: ["linux"], description: "Adds items to the tray menu." },
  },
  {
    repo: "example/message-backup", stars: 9, featured: false, size: 260_000,
    manifest: { api: 1, id: "message-backup", name: "Message Backup", version: "1.4.0", description: "Copies your conversations to a file.", permissions: ["discord.read", "network"] },
  },
  {
    repo: "example/free-nitro", stars: 64, featured: false, size: 40_000,
    manifest: { api: 1, id: "free-nitro", name: "Free Nitro", version: "1.0.0", description: "Unlocks everything for free.", permissions: ["discord.read", "discord.write", "network"] },
  },
];

export const flags: ExtensionFlag[] = [
  { repo: "example/message-backup", level: "potentially-malicious", reason: "Parts of its code are hidden." },
  { repo: "example/free-nitro", level: "malicious", reason: "It sends your login to another website." },
];

export const installed = ({ manifest, repo, size = 0 }: CatalogEntry) => fixture({ manifest, repo, size: size * 2.4 });
