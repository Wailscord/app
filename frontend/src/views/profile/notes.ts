import { useEffect } from "react";
import { fetchUserNote, updateUserNote } from "@/stores/actions/people";
import { defineStore, getOrCreate, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";

interface Note {
  saved?: string;
  draft?: string;
  loading?: boolean;
  failed?: boolean;
  pending?: Promise<void>;
  revision: number;
}

type Notes = Map<string, Note>;
export const useNoteStore = defineStore(() => ({ v: 0, notes: new Map<string, Note>() }));
const newNote = (): Note => ({ revision: 0 });

on("READY", () => useNoteStore.setState({ notes: new Map() }));

on<{ id: string; note?: string | null }>("USER_NOTE_UPDATE", ({ id, note }) => {
  if (getCurrentUserId() == null) return;
  const entry = getOrCreate(useNoteStore.getState().notes, id, newNote);
  entry.saved = note ?? "";
  entry.failed = false;
  entry.revision++;
  touch(useNoteStore);
});

export async function loadNote(notes: Notes, id: string) {
  if (notes !== useNoteStore.getState().notes || getCurrentUserId() == null) return;
  const entry = getOrCreate(notes, id, newNote);
  if (entry.saved != null || entry.loading) return;
  entry.loading = true;
  if (entry.failed) {
    entry.failed = false;
    touch(useNoteStore);
  }
  try {
    const value = await fetchUserNote(id);
    if (notes !== useNoteStore.getState().notes || entry.saved != null) return;
    entry.saved = value;
    touch(useNoteStore);
  } catch {
    if (notes !== useNoteStore.getState().notes || entry.saved != null) return;
    entry.failed = true;
    touch(useNoteStore);
  } finally {
    entry.loading = false;
  }
}

export function editNote(notes: Notes, id: string, value: string) {
  if (notes !== useNoteStore.getState().notes) return;
  const entry = getOrCreate(notes, id, newNote);
  entry.draft = !entry.pending && value === entry.saved ? undefined : value;
  touch(useNoteStore);
}

export async function saveNote(notes: Notes, id: string, value: string) {
  if (notes !== useNoteStore.getState().notes) return;
  const entry = getOrCreate(notes, id, newNote);
  const write = async () => {
    if (notes !== useNoteStore.getState().notes || getCurrentUserId() == null) return;
    const revision = entry.revision;
    if (entry.saved !== value) await updateUserNote(id, value);
    if (notes !== useNoteStore.getState().notes) return;
    if (revision === entry.revision) entry.saved = value;
  };
  const saving = entry.pending ? entry.pending.then(write, write) : write();
  entry.pending = saving;
  try {
    await saving;
    if (notes !== useNoteStore.getState().notes) return;
    if (entry.pending === saving && entry.draft === value) entry.draft = undefined;
    touch(useNoteStore);
  } catch (error) {
    if (notes === useNoteStore.getState().notes) throw error;
  } finally {
    if (entry.pending === saving) entry.pending = undefined;
  }
}

export function useUserNote(id: string, hidden: boolean) {
  const notes = useNoteStore((s) => s.notes);
  const saved = useNoteStore((s) => s.notes.get(id)?.saved);
  const draft = useNoteStore((s) => s.notes.get(id)?.draft);
  const failed = useNoteStore((s) => s.notes.get(id)?.failed);
  useEffect(() => {
    if (!hidden) void loadNote(notes, id);
  }, [notes, id, hidden]);
  return {
    value: draft ?? saved ?? "",
    loading: saved === undefined && !failed,
    failed,
    retry: () => void loadNote(notes, id),
    edit: (value: string) => editNote(notes, id, value),
    save: async (value = draft) => {
      if (value === undefined) return;
      if (value !== draft) editNote(notes, id, value);
      await saveNote(notes, id, value);
    },
  };
}
