import type { ApplicationRecord } from "@/discord/games";
import { ApplicationNotFoundError, loadApplication } from "../applications";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { canUseProjects } from "../projectAccess";
import { api, DiscordAPIError } from "./messages";

const NO_ACCESS = 50001, UNKNOWN_PROJECT = 10141;
const PUBLIC_PROJECT = 2, EXTERNAL_PROJECT = 8;

export interface SharedProject {
  id: string;
  name: string;
  owner_user_id: string;
  guild_id?: string | null;
  application_id?: string | null;
  install_scope: "user" | "guild";
  flags?: number;
  has_full_access?: boolean;
  supported_surfaces?: number[];
}

export type SharedProjectStatus =
  | { type: "unavailable" } | { type: "no_access" } | { type: "expired" }
  | { type: "app"; application: ApplicationRecord }
  | { type: "ready"; application: ApplicationRecord; project: SharedProject; ticketValid: boolean };

const initial = () => ({ v: 0, status: new Map<string, SharedProjectStatus>() });
export const useSharedProjects = defineStore(initial);
const loading = new Set<string>();
const retries = new Map<string, ReturnType<typeof setTimeout>>();
const delays = new Map<string, number>();
let session = 0;

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  session++;
  for (const timer of retries.values()) clearTimeout(timer);
  retries.clear();
  delays.clear();
  loading.clear();
  useSharedProjects.setState({ ...initial(), v: useSharedProjects.getState().v + 1 });
});

export const sharedProjectKey = (applicationId: string, ticket?: string) => ticket ? `${applicationId}/${ticket}` : applicationId;

function ticketExpired(ticket: string) {
  try {
    const { exp } = JSON.parse(atob(ticket.split(".", 1)[0].replaceAll("-", "+").replaceAll("_", "/"))) as { exp?: unknown };
    return typeof exp === "number" && exp * 1000 <= Date.now();
  } catch { return false; }
}

async function readProject(applicationId: string, ticket?: string): Promise<SharedProjectStatus> {
  const application = await loadApplication(applicationId);
  const id = application.conjure_project_id;
  if (id == null) return { type: "unavailable" };
  if (!canUseProjects()) return { type: "app", application };
  try {
    const { project, share_ticket_valid: valid } = await api<{ project: SharedProject; share_ticket_valid?: boolean }>(
      "GET", `/conjure/projects/${id}`, undefined, ticket ? { ticket: [ticket] } : undefined);
    if (project?.id !== id) return { type: "unavailable" };
    return { type: "ready", application, project, ticketValid: !!ticket && valid === true };
  } catch (error) {
    if (!(error instanceof DiscordAPIError) || error.code !== NO_ACCESS && error.code !== UNKNOWN_PROJECT) throw error;
    return { type: ticket && ticketExpired(ticket) ? "expired" : "no_access" };
  }
}

export async function loadSharedProject(applicationId: string, ticket: string | undefined, visible: () => boolean): Promise<void> {
  const key = sharedProjectKey(applicationId, ticket);
  const known = useSharedProjects.getState().status.get(key);
  if (!visible() || loading.has(key) || retries.has(key) || known && !(known.type === "app" && canUseProjects())) return;
  const started = session;
  loading.add(key);
  try {
    const status = await readProject(applicationId, ticket);
    if (started !== session) return;
    useSharedProjects.getState().status.set(key, status);
    touch(useSharedProjects);
  } catch (error) {
    if (started !== session) return;
    if (error instanceof ApplicationNotFoundError) {
      useSharedProjects.getState().status.set(key, { type: "unavailable" });
      touch(useSharedProjects);
    } else retry(applicationId, ticket, visible);
  } finally { if (started === session) loading.delete(key); }
}

function retry(applicationId: string, ticket: string | undefined, visible: () => boolean) {
  const key = sharedProjectKey(applicationId, ticket);
  const previous = delays.get(key) ?? 5_000;
  const delay = Math.min(300_000, previous * (1 + 2 * Math.random()));
  delays.set(key, delay);
  retries.set(key, setTimeout(() => {
    retries.delete(key);
    void loadSharedProject(applicationId, ticket, visible);
  }, delay));
}

export function canCopyProject({ project, ticketValid }: Extract<SharedProjectStatus, { type: "ready" }>, account: string) {
  const flags = project.flags ?? 0;
  return ticketValid || !(flags & EXTERNAL_PROJECT) &&
    (project.owner_user_id === account || project.has_full_access === true || !!(flags & PUBLIC_PROJECT));
}
