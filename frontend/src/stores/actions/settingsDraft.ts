import { updateUserSettings } from "@/stores/actions";
import { touch } from "../core";
import { on } from "../dispatcher";
import { mergeSections, readSaved, setting, useUserSettingsStore, type ProtoJSON } from "../userSettings";

let editing = false;
let undo: (() => void)[] = [];

const currentDraft = () => useUserSettingsStore.getState().draft;

function comparable(value: unknown): string {
  return JSON.stringify(Array.isArray(value) ? value.toSorted() : value ?? null);
}

function changedFields(draft: ProtoJSON): ProtoJSON | null {
  const changed: ProtoJSON = {};
  for (const [section, fields] of Object.entries(draft)) {
    const entries = Object.entries(fields as ProtoJSON)
      .filter(([field, value]) => comparable(value) !== comparable(readSaved(() => setting(section, field))));
    if (entries.length) changed[section] = Object.fromEntries(entries);
  }
  return Object.keys(changed).length ? changed : null;
}

function setDraft(next: ProtoJSON | null): void {
  const draft = next && changedFields(next);
  if (!draft) undo = [];
  useUserSettingsStore.setState({ draft });
  touch(useUserSettingsStore);
}

export const isEditingSettings = () => editing;
export const hasSettingsDraft = () => currentDraft() != null;
export const useHasSettingsDraft = () => useUserSettingsStore((state) => state.draft != null);

export function startSettingsDraft(onError: (error: unknown) => void): () => void {
  editing = true;
  return () => {
    editing = false;
    saveSettingsDraft().catch(onError);
  };
}

export async function editUserSettings(edit: ProtoJSON | (() => ProtoJSON | null)): Promise<void> {
  if (!editing) return updateUserSettings(edit);
  const patch = typeof edit === "function" ? edit() : edit;
  if (patch) setDraft(mergeSections(currentDraft() ?? {}, patch));
}

export function onSettingsReset(restore: () => void): void {
  if (editing) undo.push(restore);
}

export async function saveSettingsDraft(): Promise<void> {
  const draft = currentDraft();
  if (!draft) return;
  await updateUserSettings(draft);
  const latest = currentDraft();
  setDraft(latest === draft ? null : latest);
}

export function resetSettingsDraft(): void {
  const restore = undo.toReversed();
  setDraft(null);
  for (const run of restore) run();
}

on("LOGOUT", () => { undo = []; });
