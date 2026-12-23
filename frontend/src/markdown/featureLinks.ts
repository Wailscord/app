import { snowflake } from "@/utils/snowflake";
import { shopFeaturePath } from "./shopItems";

const pages = {
  sessionManagement: "/settings/sessions",
  messageRequests: "/message-requests",
  connections: "/settings/connections",
  "family-center": "/family-center",
  "account-standing": "/settings/account/account-standing",
  "authorized-apps": "/settings/authorized-apps",
  editProfile: "/settings/profile-customization",
  store: "/store",
  "connected-games": "/settings/content-and-social/connected-games",
  "boost-settings": "/settings/guild-boosting",
};

export type FeatureAction =
  | { kind: "friends"; tab: "online" | "add" | "pending" }
  | { kind: "badges" }
  | { kind: "gift" }
  | { kind: "studentHub"; guildId: string; code?: string };

export function featureLink(path: string): FeatureAction | { kind: "page"; path: string } | undefined {
  const match = /^\/feature\/([a-zA-Z-]+)(?:\/(\d{1,20}))?\/?(?:\?([^#]*))?(?:#.*)?$/.exec(path);
  if (!match) return;
  const [, name, guildId, search] = match;
  if (guildId != null && !snowflake(guildId)) return;
  if (Object.hasOwn(pages, name)) return { kind: "page", path: pages[name as keyof typeof pages] };
  switch (name) {
    case "friends": return { kind: "friends", tab: "online" };
    case "addFriends": return { kind: "friends", tab: "add" };
    case "pendingFriends": return { kind: "friends", tab: "pending" };
    case "badges": return { kind: "badges" };
    case "gift": return { kind: "gift" };
    case "open-shop": return { kind: "page", path: shopFeaturePath(search) };
    case "boost": if (guildId) return { kind: "page", path: `/channels/${guildId}/boosts` };
  }
}

export function membershipLink(path: string): Extract<FeatureAction, { kind: "studentHub" }> | { kind: "page"; path: string } | undefined {
  const match = /^\/member-verification(-for-hub)?\/(\d{1,20})(?:\/([\w-]{1,128}))?\/?(?:[?#]|$)/.exec(path);
  if (!match || !snowflake(match[2])) return;
  const [, hub, guildId, code] = match;
  if (hub) return { kind: "studentHub", guildId, code };
  if (!code) return { kind: "page", path: `/member-verification/${guildId}` };
}
