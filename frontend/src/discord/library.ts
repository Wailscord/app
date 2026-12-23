import { snowflake } from "@/utils/snowflake";
import type { ApplicationRecord } from "./games";
import type { User } from "./types";

export const LibraryFlag = { Hidden: 1, Private: 2, OverlayDisabled: 4, Premium: 16 } as const;
export type LibraryPreference = 1 | 2 | 4;

export interface LibraryAction {
  applicationId: string;
  type: "launch" | "test-mode";
}

export function libraryAction(path: string): LibraryAction | undefined {
  const match = /^\/library\/([1-9]\d{0,18})\/(launch|test-mode)\/?$/.exec(path);
  const type = match?.[2];
  if (match && (type === "launch" || type === "test-mode")) return { applicationId: match[1], type };
}

interface Entitlement {
  type: number;
  application_id: string;
  sku_id: string;
  branches?: string[] | null;
  deleted?: boolean;
  consumed?: boolean | null;
  user_id?: string | null;
  gifter_user_id?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
}
export interface LibraryEntry {
  application: ApplicationRecord & { primary_sku_id?: string | null };
  branch_id: string;
  branch?: { id: string; name: string | null } | null;
  created_at: string;
  flags: number;
  sku: { id: string; premium?: boolean; preorder_release_at?: string | null; preorder_approximate_release_date?: string | null };
  entitlements?: Entitlement[] | null;
  isTestMode?: true;
}

export function isLibraryEntry(row: LibraryEntry): boolean {
  return row?.isTestMode == null && snowflake(row?.application?.id) && typeof row.application.name === "string" && snowflake(row.branch_id) &&
    (row.branch == null || row.branch.id === row.branch_id) && snowflake(row.sku?.id) &&
    Number.isInteger(row.flags) && row.flags >= 0 && row.flags <= 0xffffffff &&
    (row.entitlements == null || Array.isArray(row.entitlements));
}

export const libraryKey = (row: LibraryEntry) => `${row.application.id}:${row.branch_id}`;
export function libraryName({ application, branch, branch_id }: LibraryEntry): string {
  return application.id !== branch_id && branch?.name ? `${application.name} (${branch.name})` : application.name;
}

function premiumGames(user: User): boolean {
  if (user.perks == null) return user.premium_type === 2;
  const word = (user.perks as { active_perks_bitmask?: (string | number)[] }).active_perks_bitmask?.[0];
  return word != null && (typeof word !== "number" || Number.isSafeInteger(word)) && /^\d+$/.test(String(word)) &&
    (BigInt(word) & (1n << 30n)) !== 0n;
}

export function entitled(row: LibraryEntry, user: User, now: number, forLaunch = false): boolean {
  return row.entitlements?.some((grant) => {
    if (!grant || grant.deleted || !Number.isInteger(grant.type) || grant.type <= 0 || !snowflake(grant.sku_id) ||
      grant.application_id !== row.application.id || grant.user_id != null && grant.user_id !== user.id ||
      grant.type === 6 && !snowflake(grant.gifter_user_id)) return false;
    if (forLaunch && (grant.type === 4 || grant.consumed)) return false;
    if (grant.type === 2 && (!premiumGames(user) || grant.sku_id === row.sku.id && row.sku.premium === false)) return false;
    if (grant.starts_at != null && !(Date.parse(grant.starts_at) <= now)) return false;
    if (grant.ends_at != null && !(now < Date.parse(grant.ends_at))) return false;
    if (grant.branches != null && !Array.isArray(grant.branches)) return false;
    return grant.branches?.length ? grant.branches.includes(row.branch_id) : grant.application_id === row.branch_id;
  }) ?? false;
}

export function canSeeRunningGame(entry: LibraryEntry, user: User, now: number): boolean {
  return !entry.isTestMode && !(entry.flags & LibraryFlag.Hidden) && entitled(entry, user, now, true);
}

export function registeredMaster(entry: LibraryEntry, user: User, now: number): boolean {
  const { application, branch_id, sku } = entry;
  return branch_id === application.id && sku.preorder_release_at == null && sku.preorder_approximate_release_date == null &&
    canSeeRunningGame(entry, user, now);
}

export function nextLibraryBoundary(entry: LibraryEntry, now: number): number {
  let next = Infinity;
  if (!entry.entitlements) return next;
  for (const grant of entry.entitlements) {
    if (!grant || grant.deleted) continue;
    if (grant.starts_at != null) {
      const start = Date.parse(grant.starts_at);
      if (start > now && start < next) next = start;
    }
    if (grant.ends_at != null) {
      const end = Date.parse(grant.ends_at);
      if (end > now && end < next) next = end;
    }
  }
  return next;
}

export function linkedGame(entries: ReadonlyMap<string, LibraryEntry>, id: string, user: User, streamer: boolean, now: number) {
  const entry = entries.get(`${id}:${id}`);
  if (entry && !(streamer && entry.flags & LibraryFlag.Private) && registeredMaster(entry, user, now)) return entry;
}

export type LibrarySort = { column: "name" | "platform" | "lastPlayed"; descending: boolean };
export interface LibraryItem { entry: LibraryEntry; lastPlayed: number | undefined; isNew: boolean }

function matches(name: string, query: string): boolean {
  if (!query) return true;
  const text = name.toLowerCase();
  let position = 0;
  for (const char of query) {
    position = text.indexOf(char, position);
    if (position === -1) return false;
    position += char.length;
  }
  return true;
}

interface LibraryView {
  user: User;
  history?: ReadonlyMap<string, { playedAt: number }>;
  hidden: boolean;
  streamer: boolean;
  filter: string;
  sort: LibrarySort;
  locale: string;
  now: number;
}

export function libraryItems(entries: Iterable<LibraryEntry>, view: LibraryView): LibraryItem[] {
  const { user, history, hidden, streamer, filter, sort, locale, now } = view;
  const query = hidden ? "" : filter.toLowerCase(), items: LibraryItem[] = [];
  for (const entry of entries) {
    if (Boolean(entry.flags & LibraryFlag.Hidden) !== hidden || streamer && (entry.flags & LibraryFlag.Private)) continue;
    if (!matches(entry.application.name, query) || !entry.isTestMode && !entitled(entry, user, now)) continue;
    const lastPlayed = history && (history.get(entry.application.id)?.playedAt ?? 0);
    items.push({ entry, lastPlayed, isNew: lastPlayed === 0 && Date.parse(entry.created_at) > now - 7 * 86400_000 });
  }
  const byName = sort.column !== "lastPlayed" && !hidden ? new Intl.Collator(locale, { sensitivity: "base" }) : null;
  const reverse = !hidden && sort.descending && sort.column !== "platform";
  return items.sort((a, b) => {
    const recency = (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0);
    const order = byName ? byName.compare(a.entry.application.name, b.entry.application.name) :
      (!hidden && a.isNew !== b.isNew ? Number(b.isNew) - Number(a.isNew) : recency);
    return order && reverse ? -order : order || recency;
  });
}
