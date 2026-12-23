import { create } from "zustand";
import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

export const useApplications = create(() => ({ revision: 0 }));
const applications = new Map<string, ApplicationRecord>();
const requests = new Map<string, Promise<ApplicationRecord>>();
const fetchedDirectly = new Set<string>();
let epoch = 0;
const changed = () => useApplications.setState((state) => ({ revision: state.revision + 1 }));
interface ProjectApps { id: string; application_id?: string | null; preview_application_id?: string | null }
const projects = new Map<string, Pick<ProjectApps, "application_id" | "preview_application_id">>();
const publicProjectApps = new Set<string>();

on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  epoch++;
  applications.clear();
  fetchedDirectly.clear();
  requests.clear();
  projects.clear();
  publicProjectApps.clear();
  changed();
});

on<{ project_id: string; project?: ProjectApps; removed?: boolean }>("CONJURING_PROJECT_UPDATE", ({ project_id: id, project, removed }) => {
  if (!id) return;
  if (removed) {
    if (projects.delete(id)) changed();
    return;
  }
  if (!project || project.id !== id) return;
  const { application_id, preview_application_id } = project;
  if (application_id != null && !snowflake(application_id) || preview_application_id != null && !snowflake(preview_application_id)) return;
  const old = projects.get(id);
  if (old?.application_id === application_id && old?.preview_application_id === preview_application_id) return;
  if (application_id || preview_application_id) projects.set(id, { application_id, preview_application_id });
  else projects.delete(id);
  changed();
});

export function rememberProjectApplications(rows: Iterable<Pick<ApplicationRecord, "id" | "conjure_project_id">>) {
  const size = publicProjectApps.size;
  for (const app of rows) if (app.conjure_project_id != null) publicProjectApps.add(app.id);
  if (size !== publicProjectApps.size) changed();
}

export function isProjectApplication(app: Pick<ApplicationRecord, "id" | "conjure_project_id">) {
  if (app.conjure_project_id != null || applications.get(app.id)?.conjure_project_id != null || publicProjectApps.has(app.id)) return true;
  for (const project of projects.values()) {
    if (project.application_id === app.id || project.preview_application_id === app.id) return true;
  }
  return false;
}

export function getApplication(id: string): ApplicationRecord | undefined { return applications.get(id); }

export function isApplicationRestricted(app: ApplicationRecord, nsfwAllowed: boolean | null | undefined): boolean {
  if (nsfwAllowed === true) return false;
  const record = getApplication(app.id);
  return gameIsRestricted(app, false) || !!record && record !== app && gameIsRestricted(record, false);
}

export function connectionApplication(application: ApplicationRecord): ApplicationRecord | undefined {
  if (application.type !== 5) return application;
  const linked = application.linked_games?.find((game) => game.type === 2);
  if (!linked) return undefined;
  if (linked.application?.id === linked.id) return linked.application;
  return applications.get(linked.id);
}

export function getPublicActivity(id: string): ApplicationRecord | undefined {
  return fetchedDirectly.has(id) ? applications.get(id) : undefined;
}

export class ApplicationNotFoundError extends Error {}

export function loadApplication(id: string, direct = false): Promise<ApplicationRecord> {
  const pending = requests.get(id);
  if (pending) return pending;
  const cached = direct ? getPublicActivity(id) : applications.get(id);
  if (cached) return Promise.resolve(cached);
  const account = getCurrentUserId(), generation = epoch;
  const current = () => generation === epoch && account !== "" && account === getCurrentUserId();
  const request = (async () => {
    if (!current() || !/^\d+$/.test(id)) throw new Error("The application is unavailable.");
    const rows = await api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: [id] });
    if (!current()) throw new DOMException("The Discord session changed", "AbortError");
    const application = rows.find((row) => row.id === id);
    if (!application) throw new ApplicationNotFoundError("Discord did not return this application.");
    let officialApplication: ApplicationRecord | undefined;
    if (application.type === 5) {
      const official = application.linked_games?.find((game) => game.type === 2);
      if (official && !official.application?.id) {
        const linkedRows = await api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: [official.id] });
        officialApplication = linkedRows.find((row) => row.id === official.id);
        if (!officialApplication) throw new Error("Discord did not return this game's official application.");
      }
    }
    if (!current()) throw new DOMException("The Discord session changed", "AbortError");
    applications.set(id, application);
    fetchedDirectly.add(id);
    if (officialApplication && !fetchedDirectly.has(officialApplication.id)) {
      applications.set(officialApplication.id, officialApplication);
      fetchedDirectly.add(officialApplication.id);
    }
    for (const linked of application.linked_games ?? []) {
      if (linked.application?.id === linked.id && !fetchedDirectly.has(linked.id)) applications.set(linked.id, linked.application);
    }
    changed();
    return application;
  })().finally(() => { if (requests.get(id) === request) requests.delete(id); });
  requests.set(id, request);
  return request;
}
