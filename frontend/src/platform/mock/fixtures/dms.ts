import type { Channel, RelationshipType } from "@/discord/types";
import { DAY, NOW, iso, sf } from "../util";
import { U, type UserKey } from "./users";

const T2023 = Date.UTC(2023, 0, 10);

function dm(k: number, user: UserKey): Channel {
  return { id: sf(T2023 + k * 11 * DAY, k), type: 1, flags: 0, last_message_id: null, recipient_ids: [U[user].id], is_message_request: false, is_spam: false };
}

function group(k: number, name: string | null, owner: UserKey, users: UserKey[]): Channel {
  return {
    id: sf(T2023 + k * 11 * DAY, k),
    type: 3,
    flags: 0,
    name,
    icon: null,
    owner_id: U[owner].id,
    last_message_id: null,
    recipient_ids: users.map((u) => U[u].id),
    blocked_user_warning_dismissed: false,
  };
}

export const DMS = {
  nova: dm(1, "nova"),
  lena: dm(2, "lena"),
  pingu: dm(3, "pingu"),
  otto: dm(4, "otto"),
  kai: dm(5, "kai"),
  weekend: group(6, "Weekend plans", "juno", ["juno", "milo", "cleo"]),
  unnamed: group(7, null, "me", ["kai", "ada"]),
  cleo: { ...dm(8, "cleo"), is_message_request: true },
  vex: { ...dm(9, "vex"), is_spam: true, flags: 1 << 5 },
};

export interface RelationshipFixture {
  id: string;
  type: RelationshipType;
  user_id: string;
  nickname: string | null;
  since: string;
  note?: string;
  is_spam_request: boolean;
  user_ignored: boolean;
  origin_application_id: null;
}

const rel = (user: UserKey, type: RelationshipType, daysAgo: number, nickname: string | null = null): RelationshipFixture => ({
  id: U[user].id,
  type,
  user_id: U[user].id,
  nickname,
  since: iso(NOW - daysAgo * DAY),
  is_spam_request: false,
  user_ignored: false,
  origin_application_id: null,
});

export const RELATIONSHIPS: RelationshipFixture[] = [
  rel("nova", 1, 800),
  rel("milo", 1, 640),
  rel("ada", 1, 500),
  rel("juno", 1, 420),
  rel("kai", 1, 380, "kai (work)"),
  rel("lena", 1, 300),
  rel("rhea", 1, 210),
  rel("sol", 1, 150),
  rel("taro", 1, 90),
  rel("yuki", 1, 60),
  rel("bram", 1, 45),
  { ...rel("iris", 1, 20), user_ignored: true },
  rel("otto", 1, 12),
  { ...rel("emi", 3, 1), note: "Hey Wren, up for another game?" },
  rel("gus", 3, 3),
  rel("finn", 4, 2),
  rel("dax", 2, 30),
  ...(new URLSearchParams(globalThis.location?.search).get("appChannel") === "blocked" ? [rel("pingu", 2, 1)] : []),
];
