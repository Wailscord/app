import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { AppAuthorization } from "@/discord/connections";
import { connectionApplication, loadApplication } from "./applications";
import { fetchAuthorizations } from "./actions/connections";
import { on } from "./dispatcher";
import { getCurrentUserId, useCurrentUser } from "./user";
import { snowflake } from "@/utils";

const useVersion = create(() => ({ v: 0 }));
const applications = new Map<string, string>();
const grants = new Map<string, string>();
const scopes = new Map<string, readonly string[]>();
const fetched = new Set<string>();
const pending = new Map<string, Promise<void>>();
const grantLookups = new Map<string, Promise<void>>();
let fullFetched = false;
let epoch = 0;
const changed = () => useVersion.setState((state) => ({ v: state.v + 1 }));

on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => {
  epoch++;
  applications.clear(); grants.clear(); scopes.clear(); fetched.clear(); pending.clear(); grantLookups.clear(); fullFetched = false;
  changed();
});
on("USER_AUTHORIZED_APPS_UPDATE", (raw) => {
  const update = raw as { isFullFetch: boolean; tokens: Record<string, AppAuthorization | null> };
  if (update.isFullFetch) { grants.clear(); scopes.clear(); fullFetched = true; }
  for (const [id, grant] of Object.entries(update.tokens)) {
    if (grant && (grant.application.id !== id || !snowflake(grant.id))) continue;
    fetched.add(id);
    if (grant) { grants.set(id, grant.id); scopes.set(id, grant.scopes); } else { grants.delete(id); scopes.delete(id); }
  }
  changed();
});
on("OAUTH2_TOKEN_CREATE", (raw) => {
  const grant = raw as { id: string; application: { id: string }; scopes?: string[] };
  if (!snowflake(grant.application?.id) || !snowflake(grant.id)) return;
  grants.set(grant.application.id, grant.id); scopes.set(grant.application.id, grant.scopes ?? []); changed();
});
on("OAUTH2_TOKEN_DELETE", (raw) => {
  const grant = raw as { id: string; applicationId?: string; application_id?: string };
  const id = grant.applicationId ?? grant.application_id;
  if (id && grants.get(id) === grant.id) { grants.delete(id); scopes.delete(id); changed(); }
});

export function hasApplicationGrant(id: string, expectedGrantId?: string) {
  return expectedGrantId === undefined ? grants.has(id) : grants.get(id) === expectedGrantId;
}

export function applicationGrantId(applicationId: string | null, expectedParent?: string): string | null | undefined {
  const parent = applicationId == null ? undefined : applications.get(applicationId);
  if (!parent || (expectedParent != null && expectedParent !== parent) || (!fullFetched && !fetched.has(parent))) return;
  return grants.get(parent) ?? null;
}

export function applicationAuthorization(applicationId: string | null): { fetched: boolean; hasAlreadyLinked: boolean } {
  const id = applicationGrantId(applicationId);
  return { fetched: id !== undefined, hasAlreadyLinked: id != null };
}

const statScopes = ["application_identities.write", "managed_platform.application_identities.write", "sdk.social_layer", "sdk.social_layer_presence"];

export function onceAuthorized(applicationId: string, then: () => void) {
  const started = epoch;
  const stop = useVersion.subscribe(() => {
    if (started === epoch && !applicationGrantId(applicationId)) return;
    stop();
    if (started === epoch) then();
  });
  return stop;
}

export function grantLacksStats(applicationId: string) {
  const parent = applications.get(applicationId);
  return !!applicationGrantId(applicationId) && !!parent && !statScopes.some((scope) => scopes.get(parent)?.includes(scope));
}

function loadGrants(ids: string[]) {
  const missing = ids.filter((id) => !fullFetched && !fetched.has(id) && !grantLookups.has(id));
  if (missing.length) {
    const lookup = fetchAuthorizations(missing).then(() => undefined).finally(() => {
      for (const id of missing) if (grantLookups.get(id) === lookup) grantLookups.delete(id);
    });
    for (const id of missing) grantLookups.set(id, lookup);
  }
  return Promise.all(new Set(ids.map((id) => grantLookups.get(id))));
}

export function useApplicationGrant(id?: string) {
  const linked = useVersion(() => !!id && grants.has(id));
  const user = useCurrentUser();
  useEffect(() => {
    if (user && id) void loadGrants([id]).catch(() => undefined);
  }, [user?.id, epoch, id]);
  return linked;
}

export function useLinkedApplicationIds(ids: string[]): ReadonlySet<string> {
  const revision = useVersion((s) => s.v);
  const user = useCurrentUser();
  const key = ids.join(",");
  useEffect(() => {
    if (user && key) void loadGrants(key.split(",")).catch(() => undefined);
  }, [user?.id, epoch, key]);
  return useMemo(() => new Set(key.split(",").filter((id) => grants.has(id))), [revision, key]);
}

export function loadApplicationAuthorization(applicationId: string): Promise<void> {
  const existing = pending.get(applicationId);
  if (existing) return existing;
  const account = getCurrentUserId(), generation = epoch;
  if (!account) return Promise.resolve();
  const current = () => epoch === generation && getCurrentUserId() === account;
  const request = (async () => {
    let parent = applications.get(applicationId);
    if (parent == null) {
      const metadata = await loadApplication(applicationId);
      if (!current()) return;
      const application = connectionApplication(metadata);
      if (!application) return;
      parent = application.parent_id ?? application.id;
      if (!snowflake(parent)) return;
      applications.set(applicationId, parent); changed();
    }
    if (!current() || fullFetched || fetched.has(parent)) return;
    await loadGrants([parent]);
  })().catch(() => {
    if (!current()) return;
    changed();
  }).finally(() => { if (current()) pending.delete(applicationId); });
  pending.set(applicationId, request);
  return request;
}

export function useApplicationAuthorization(applicationId: string | null): { fetched: boolean; hasAlreadyLinked: boolean } {
  useVersion((state) => state.v);
  const user = useCurrentUser();
  useEffect(() => {
    if (applicationId && user) void loadApplicationAuthorization(applicationId);
  }, [applicationId, user?.id, epoch]);
  return applicationAuthorization(applicationId);
}
