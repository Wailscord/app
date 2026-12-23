import { proxied } from "@/platform/native";
import { isChangelogDate } from "@/router/settings";
import { updateUserSettings } from "@/stores/actions/misc";
import { useChangelog, type ChangelogRequest } from "@/stores/changelog";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId } from "@/stores/user";
import { setting } from "@/stores/userSettings";
import { discordMediaURL } from "@/utils/externalURL";
import { compareIds, snowflake } from "@/utils/snowflake";

export interface Changelog {
  id: string;
  date: string;
  body: string;
  image?: string;
  videoId?: string;
}

function seen(id: string) {
  const previous = setting("userContent", "lastReceivedChangelogId");
  return snowflake(previous) && compareIds(id, previous) <= 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function select(config: unknown, build: number, editions?: string[]) {
  if (!record(config) || !Number.isSafeInteger(build)) return "failed";
  let selected: { id: string; startup: boolean } | undefined;
  let minimum = 0;
  let valid = false;
  for (const [id, row] of Object.entries(config)) {
    if (!snowflake(id) || !record(row)) continue;
    const version = row.min_version;
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version <= 0) continue;
    valid = true;
    if (version > build) continue;
    editions?.push(id);
    if (version > minimum) {
      selected = { id, startup: row.show_on_startup === true };
      minimum = version;
    }
  }
  return selected ?? (valid ? "outdated" : "failed");
}

async function readFile(path: string, signal: AbortSignal): Promise<unknown> {
  const bucket = Math.floor(new Date().getMinutes() / 5);
  const url = proxied(`https://cdn.discordapp.com/changelogs/${path}.json?x=${bucket}`);
  if (!url || signal.aborted) return;
  try {
    const response = await fetch(url, { signal, credentials: "omit", redirect: "error" });
    if (response.ok) return await response.json();
  } catch { return undefined; }
}

async function localized(id: string, locale: string, signal: AbortSignal): Promise<Changelog | undefined> {
  if (!/^[a-z]{2,3}(?:-[a-zA-Z]{2,4})?$/.test(locale)) return;
  const file = await readFile(`0/${id}/${locale}`, signal);
  if (!record(file) || file.changelog_id !== id || file.locale !== locale || !isChangelogDate(file.date) ||
    typeof file.content !== "string" || !file.content.trim() || file.content.length > 65536) return;
  const entry: Changelog = { id, date: file.date, body: file.content };
  if (typeof file.asset === "string") {
    if (file.asset_type === 0 && /^[\w-]{11}$/.test(file.asset)) entry.videoId = file.asset;
    if (file.asset_type === 1) entry.image = discordMediaURL(file.asset);
  }
  return entry;
}

async function datedEdition(ids: string[], date: string, locale: string, signal: AbortSignal, current: () => boolean) {
  for (const id of ids) {
    if (signal.aborted || !current()) break;
    const source = await localized(id, "en-US", signal);
    if (source?.date !== date) continue;
    if (locale === "en-US" || !current()) return source;
    const translation = await localized(id, locale, signal);
    return translation?.date === date ? translation : source;
  }
}

function dateKey(account: string) { return `wailscord:lastChangeLogDate:${account}`; }

export function closeChangelog(request: ChangelogRequest, entry?: Changelog) {
  if (useChangelog.getState().request !== request) return;
  useChangelog.setState({ request: null });
  if (!entry || getCurrentUserId() !== request.account) return;
  if (request.date && (entry.date !== request.date || entry.id !== useChangelog.getState().latestId)) return;
  const key = dateKey(request.account);
  const previous = readJSON<unknown>(key, null);
  if (!isChangelogDate(previous) || previous < entry.date) writeJSON(key, entry.date);
  if (seen(entry.id) || !setting("versions")) return;
  const version = useChangelog.getState().v;
  void updateUserSettings(() => {
    if (version !== useChangelog.getState().v || seen(entry.id)) throw new DOMException("Stale changelog", "AbortError");
    return { userContent: { lastReceivedChangelogId: entry.id } };
  }).catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) console.warn("[changelog] Could not sync read status");
  });
}

export type ChangelogResult = Changelog | "failed" | "outdated";

export async function loadChangelog(request: ChangelogRequest, build: number, locale: string, signal: AbortSignal): Promise<ChangelogResult | null> {
  const current = () => !signal.aborted && useChangelog.getState().request === request && getCurrentUserId() === request.account;
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const editions: string[] | undefined = request.date ? [] : undefined;
  const selected = select(await readFile("config_0", lifetime), build, editions);
  if (!current()) return null;
  if (typeof selected === "string") {
    if (selected === "outdated") useChangelog.setState({ latestId: null });
    return request.manual ? selected : null;
  }
  const { id, startup } = selected;
  useChangelog.setState({ latestId: id });
  if (request.date && editions) {
    const entry = await datedEdition(editions, request.date, locale, lifetime, current);
    return current() ? entry ?? "failed" : null;
  }
  if (!request.manual && (!startup || !setting("versions") || seen(id))) return null;
  let entry = await localized(id, locale, lifetime);
  if (!entry && locale !== "en-US" && current()) entry = await localized(id, "en-US", lifetime);
  if (!current()) return null;
  if (request.manual) return entry ?? "failed";
  if (!entry || seen(id)) return null;
  const previous = readJSON<unknown>(dateKey(request.account), null);
  if (!isChangelogDate(previous)) closeChangelog(request, entry);
  else if (entry.date > previous) return entry;
  return null;
}
