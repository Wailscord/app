import { api } from "./messages";

export interface SafetyTask {
  task_id: string;
  task_type: number;
  ui_component?: { component: { type: string; link_code?: unknown; link_code_expires_at?: unknown; pending_requests?: unknown } } | null;
  flow_context: { flow_id: string; tasks: { task_type: number }[] };
}

export interface GuardianRequest { parent_id: string; parent_username: string; parent_avatar: string | null; created_at: string }

export async function fetchSafetyTask() {
  return await api<SafetyTask | null | undefined>("GET", "/safety-flows/task") ?? null;
}

export function completeSafetyTask({ task_id, flow_context }: SafetyTask) {
  return api<void>("POST", "/safety-flows/task", { task_id, flow_id: flow_context.flow_id, data: { type: "empty" } });
}
