import type { SafetyTask } from "@/stores/actions/safetyFlow";
import { emit } from "../emitter";
import { iso, NOW, MINUTE } from "../util";
import { noContent, ok, type Route } from "./core";

const types: Record<number, string> = { 9: "age_verification", 10: "parental_consent_connection", 11: "app_store_parental_revocation" };
const steps = (new URLSearchParams(globalThis.location?.search).get("safetyTasks") ?? "9,10").split(",").map(Number);
let done = 0;

function current(): SafetyTask | null {
  if (done >= steps.length) return null;
  const type = steps[done];
  return {
    task_id: `task-${done}`, task_type: type, flow_context: { flow_id: "mock-flow", tasks: steps.map((task_type) => ({ task_type })) },
    ui_component: { component: {
      type: types[type] ?? "refresh_app", link_code: "mock-guardian-code", link_code_expires_at: iso(Date.now() + 5 * MINUTE),
      pending_requests: [{ parent_id: "900000000000000001", parent_username: "sam.guardian", parent_avatar: null, created_at: iso(NOW - 12 * MINUTE) }],
    } },
  };
}

export const safetyFlowRoutes: Route[] = [
  { method: "GET", pattern: /^\/safety-flows\/task$/, handler: () => {
    const task = current();
    return task ? ok(task) : noContent();
  } },
  { method: "POST", pattern: /^\/safety-flows\/task$/, handler: () => {
    done++;
    if (!current()) emit("discord:dispatch", { t: "USER_REQUIRED_ACTION_UPDATE", s: null, d: { required_action: null } });
    return ok({});
  } },
];
