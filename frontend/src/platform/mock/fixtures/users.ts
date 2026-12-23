import type { CurrentUser, User } from "@/discord/types";
import { DAY, pick, rng, sf } from "../util";
import { fixtureAccounts } from "../accounts";
import { channelActivity, orbitApp } from "./channelActivity";

const F = {
  HYPESQUAD_BRILLIANCE: 1 << 7,
  HYPESQUAD_BRAVERY: 1 << 6,
  HYPESQUAD_BALANCE: 1 << 8,
  EARLY_SUPPORTER: 1 << 9,
  VERIFIED_BOT: 1 << 16,
  VERIFIED_DEVELOPER: 1 << 17,
  ACTIVE_DEVELOPER: 1 << 22,
} as const;

const T2019 = Date.UTC(2019, 2, 1);

function user(n: number, username: string, globalName: string | null, extra: Partial<User> = {}): User {
  return {
    id: sf(T2019 + (n < 100 ? n * 37 : 600 + (n - 100) * 5) * DAY + n * 123457, n),
    username,
    discriminator: "0",
    global_name: globalName,
    avatar: null,
    avatar_decoration_data: null,
    banner: null,
    accent_color: null,
    public_flags: 0,
    flags: 0,
    primary_guild: null,
    collectibles: null,
    display_name_styles: null,
    clan: null,
    ...extra,
  };
}

const options = new URLSearchParams(globalThis.location?.search);
const accountInfo = options.get("accountInfo");
const familyMode = options.get("familyCenter");
const wren: CurrentUser = {
  ...user(0, "wren.dev", "Wren", { public_flags: F.HYPESQUAD_BALANCE, premium_type: 2 }),
  flags: options.has("urgent") ? 1 << 13 : 0,
  email: accountInfo === "unclaimed" || accountInfo === "phone" || options.get("verification") === "claim" ? null : "wren@example.invalid",
  has_bounced_email: accountInfo === "bounced",
  verified: accountInfo !== "unverified" && accountInfo !== "unclaimed" && accountInfo !== "phone" &&
    options.get("verification") !== "email" && options.get("verification") !== "claim",
  mfa_enabled: true,
  phone: accountInfo === "phone" || accountInfo === "unverified" ? "+12025550141" : null,
  locale: "en-US",
  nsfw_allowed: !["teen", "incoming", "code-error", "code-expiring"].includes(familyMode ?? ""),
  bio: "Building a Discord client in Go and React.\nSay hi in **#general**.",
  pronouns: "they/them",
  premium: true,
  purchased_flags: 0,
  restricted_schedule: (() => {
    const mode = options.get("restrictedHours");
    if (mode !== "active" && mode !== "upcoming" && mode !== "disabled") return null;
    const start = new Date();
    start.setMinutes(start.getMinutes() + (mode === "upcoming" ? 15 : -1), 0, 0);
    const end = new Date(start);
    end.setMinutes(end.getMinutes() + 60);
    return { rules: [{ rule_id: "offline-self-downtime", label: "Offline downtime", days: [start.getDay() || 7], enabled: mode !== "disabled",
      start_time: { hours: start.getHours(), minutes: start.getMinutes() }, end_time: { hours: end.getHours(), minutes: end.getMinutes() } }] };
  })(),
  banner_color: "#5865f2",
  accent_color: 5793266,
  desktop: true,
  mobile: false,
};

export const accounts = fixtureAccounts([
  wren,
  ...["Piper", "Reed", "Sage", "Robin"].map((name, i) => ({
    ...user(22 + i, `${name.toLowerCase()}.dev`, name),
    email: `${name.toLowerCase()}@example.invalid`,
    verified: true,
    locale: "en-US",
    desktop: true,
  })),
]);
export const ME: CurrentUser = accounts.me;

export const U = {
  me: ME as User,
  nova: user(1, "nova_k", "Nova", { premium_type: 2, public_flags: F.HYPESQUAD_BRAVERY | F.ACTIVE_DEVELOPER, accent_color: 15418782 }),
  milo: user(2, "milo", "Milo Ferraz", { public_flags: F.EARLY_SUPPORTER }),
  ada: user(3, "ada.lovelace_", "Ada", { premium_type: 1 }),
  juno: user(4, "junebug", "Juno"),
  kai: user(5, "kai.dev", "Kai", { public_flags: F.VERIFIED_DEVELOPER }),
  lena: user(6, "lenaaa", "Lena", { premium_type: 2 }),
  otto: user(7, "otto_m", null),
  rhea: user(8, "rhea", "Rhea", { public_flags: F.HYPESQUAD_BRILLIANCE }),
  sol: user(9, "solstice", "Sol"),
  taro: user(10, "taro_t", "Taro"),
  vex: user(11, "vexillology", "Vex"),
  yuki: user(12, "yuki.s", "Yuki"),
  bram: user(13, "bram", "Bram"),
  cleo: user(14, "cleopatra.exe", "Cleo"),
  dax: user(15, "dax", "Dax"),
  emi: user(16, "emi_writes", "Emi"),
  finn: user(17, "finnegan", "Finn"),
  gus: user(18, "gusgus", "Gus"),
  iris: user(19, "iris.b", "Iris"),
  pingu: user(20, "Pingu", null, { bot: true, discriminator: "4821", public_flags: F.VERIFIED_BOT }),
  warden: user(21, "Warden", null, { bot: true, discriminator: "0381" }),
  system: {
    id: "643945264868098049",
    username: "Discord",
    discriminator: "0000",
    global_name: null,
    avatar: null,
    system: true,
    bot: true,
    public_flags: 1,
  } as User,
} satisfies Record<string, User>;

export type UserKey = keyof typeof U;

const ADJECTIVES = ["quiet", "lucky", "brave", "sleepy", "cosmic", "velvet", "rusty", "neon", "mellow", "swift", "pixel", "frosty", "amber", "lunar", "crimson", "tidal"];
const NOUNS = ["otter", "falcon", "maple", "comet", "badger", "willow", "lantern", "harbor", "cactus", "ember", "koi", "raven", "pebble", "fern", "nimbus", "quill"];
const NAMES = ["Alex", "Sam", "Robin", "Jules", "Max", "Noor", "Ezra", "Lior", "Mika", "Remy", "Tess", "Ivo", "Zara", "Pia", "Luca", "Nia", "Odin", "Bea", "Cyrus", "Dina"];

export const CROWD: User[] = (() => {
  const r = rng(0x5eed);
  const out: User[] = [];
  for (let i = 0; i < 300; i++) {
    const username = `${pick(r, ADJECTIVES)}${pick(r, NOUNS)}${Math.floor(r() * 900 + 100)}`;
    const globalName = r() < 0.6 ? `${pick(r, NAMES)} ${String.fromCharCode(65 + Math.floor(r() * 26))}.` : null;
    out.push(user(100 + i, username, globalName, { bot: i % 97 === 13 ? true : undefined }));
  }
  return out;
})();

export const projectBots = accounts.primary && new URLSearchParams(globalThis.location?.search).has("conjure") ?
  [user(22, "Sketch Pad", null, { bot: true }), user(23, "Sketch Pad (Preview)", null, { bot: true })] : [];
export const ALL_USERS: User[] = [...Object.values(U), ...projectBots, ...CROWD];
if (channelActivity) ALL_USERS.push(user(24, orbitApp.name, null, { id: orbitApp.id, bot: true }));
