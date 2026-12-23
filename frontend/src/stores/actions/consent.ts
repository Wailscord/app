import type { CurrentUser } from "@/discord/types";
import { api } from "./messages";
import { familyIsManaged } from "../familyCenter";
import { on } from "../dispatcher";
import { cacheJSON, defineStore, readJSON, touch } from "../core";
import type { ReadyPayload } from "../normalize";
import { useUserStore } from "../user";

export type Consent = "usage_statistics" | "personalization";
type ConsentResponse = Partial<Record<Consent, { consented: boolean }>>;

function readConsents(body: ConsentResponse | null | undefined) {
  const usage_statistics = body?.usage_statistics?.consented;
  const personalization = body?.personalization?.consented;
  if (typeof usage_statistics !== "boolean" || typeof personalization !== "boolean") return null;
  return { usage_statistics, personalization };
}

export const useDataConsents = defineStore(() => ({ v: 0, values: null as Record<Consent, boolean> | null, saving: false }));
let generation = 0;
on<{ consents?: ConsentResponse }>("READY", ({ consents }) => {
  generation++;
  useDataConsents.setState({ values: readConsents(consents), saving: false });
});
on<ConsentResponse>("UPDATE_CONSENTS", (consents) => {
  useDataConsents.setState(({ v }) => ({ v: v + 1, values: readConsents(consents) }));
});
on("LOGOUT", () => { generation++; });

async function requestConsents(change?: { key: Consent; enabled: boolean }) {
  const session = generation, { currentUserId, authSession } = useUserStore.getState();
  if (!currentUserId) throw new DOMException("Not signed in", "AbortError");
  const { v, saving } = useDataConsents.getState();
  if (change) {
    if (familyIsManaged()) throw new Error("A parent or guardian manages these settings.");
    if (saving) throw new DOMException("A consent update is already pending", "InvalidStateError");
    useDataConsents.setState({ saving: true });
  }
  try {
    const body = change
      ? await api<ConsentResponse>("POST", "/users/@me/consent", {
        grant: change.enabled ? [change.key] : [], revoke: change.enabled ? [] : [change.key],
      })
      : await api<ConsentResponse>("GET", "/users/@me/consent");
    const user = useUserStore.getState();
    if (session !== generation || currentUserId !== user.currentUserId || authSession?.hash !== user.authSession?.hash) {
      throw new DOMException("The account session changed", "AbortError");
    }
    const current = useDataConsents.getState();
    if (!change && v !== current.v && current.values) return current.values;
    const values = readConsents(body);
    if (!values) throw new Error("Discord didn't return both data usage settings.");
    if (change && values[change.key] !== change.enabled) throw new Error("Discord didn't confirm the change to your data usage settings.");
    useDataConsents.setState({ v: current.v + 1, values });
    return values;
  } finally {
    if (change && session === generation) useDataConsents.setState({ saving: false });
  }
}

export function definePersonalizedCache<T extends object>(name: string, lifetime: number, empty: T, request: () => Promise<T | undefined>) {
  const storage = (account: string) => `${name}:${account}`;
  const store = defineStore(() => ({ ...empty, fetched: 0, v: 0 }));
  let pending = false;
  on<ReadyPayload>("READY", ({ user }) => {
    const saved = readJSON<Partial<T> | null>(storage(user.id), null);
    store.setState((state) => ({ ...state, ...empty, fetched: 0, ...saved }));
  });
  async function load() {
    const account = useUserStore.getState().currentUserId;
    if (!account || pending || Date.now() - store.getState().fetched <= lifetime || useDataConsents.getState().values?.personalization !== true) return;
    pending = true;
    const found = await request().catch(() => undefined);
    pending = false;
    if (!found || useUserStore.getState().currentUserId !== account) return;
    const next = { ...found, fetched: Date.now() };
    store.setState((state) => ({ ...state, ...next }));
    touch(store);
    cacheJSON(storage(account), next);
  }
  return { store, load };
}

export function fetchConsents() {
  return requestConsents();
}

export function setConsent(key: Consent, enabled: boolean) {
  return requestConsents({ key, enabled });
}

export const dataTypes = ["Account", "Analytics", "Activities", "Ads", "Messages", "Servers", "Zendesk"] as const;
export type DataType = typeof dataTypes[number];

type Harvest = { created_at: string };

function nextRequestAt(body: Harvest | null) {
  const created = typeof body?.created_at === "string" ? Date.parse(body.created_at) : NaN;
  if (!Number.isFinite(created)) throw new Error("Discord didn't return a valid data request date.");
  return created + 30 * 86_400_000;
}

export async function fetchDataRequest() {
  const result = await api<Harvest | null>("GET", "/users/@me/harvest");
  return result === null ? null : nextRequestAt(result);
}

export function requestEligibility(user: CurrentUser, next: number | null, now: number) {
  if (!user.verified) return { reason: "not_verified" } as const;
  if (((user.flags ?? 0) | (user.public_flags ?? 0)) & 1) return { reason: "staff" } as const;
  if (next !== null && next > now) return { reason: "rate_limited", next } as const;
  return { reason: "allowed" } as const;
}

export async function requestData(backends: DataType[]) {
  if (!backends.length) throw new Error("Choose at least one type of data.");
  const next = nextRequestAt(await api<Harvest>("POST", "/users/@me/harvest", { backends }));
  if (next <= Date.now()) throw new Error("Discord didn't confirm a new data request.");
  return next;
}
