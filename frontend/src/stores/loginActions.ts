import { create } from "zustand";
import { readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

const key = "LoginRequiredActionStore";

export const useLoginActions = create(() => ({ actions: readJSON<Record<string, string[]>>(key, {}), attempted: "" }));

function setActions(userId: string, required: readonly string[] | undefined) {
  const { [userId]: _, ...actions } = useLoginActions.getState().actions;
  if (required?.length) actions[userId] = [...required];
  writeJSON(key, actions);
  useLoginActions.setState({ actions });
}

export function recordLogin(userId: string, required?: readonly string[]) {
  setActions(userId, required);
  useLoginActions.setState({ attempted: userId });
}

export function mustUpdatePassword(userId: string): boolean {
  return !!useLoginActions.getState().actions[userId]?.includes("update_password");
}

on("PASSWORD_UPDATED", () => {
  const id = getCurrentUserId();
  if (id) setActions(id, undefined);
});
