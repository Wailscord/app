import { t, type MessageKey } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { filterActions, type AuditLog } from "./records";

const find = ({ changes }: AuditLog, key: string) => changes.find((change) => change.key === key);
const TIMEOUT = "communication_disabled_until";

export function memberTitle(log: AuditLog): string | undefined {
  if (find(log, TIMEOUT)) return t("z3wbj8");
  const [, label, next] = filterActions.find(([action]) => action === log.action) ?? [];
  return label && t(next ? refreshed(label, next) : label);
}

const units: [number, MessageKey, string][] = [[1440, "k2UNz+", "days"], [60, "xCjYxK", "hours"], [1, "iXLF9W", "minutes"]];

function timeoutLength(milliseconds: number) {
  const minutes = Math.round(milliseconds / 60_000);
  for (const [size, key, name] of units) if (minutes >= size) return t(key, { [name]: Math.floor(minutes / size) });
  return t("geSp4K", { seconds: Math.round(milliseconds / 1000) });
}

export function memberContext(log: AuditLog): string | undefined {
  const timeout = find(log, TIMEOUT);
  if (timeout) {
    if (typeof timeout.new_value === "string") return timeoutLength(Date.parse(timeout.new_value) - log.start);
    return timeout.old_value == null ? undefined : t("MA1ltr");
  }
  const added = find(log, "$add"), removed = find(log, "$remove");
  if (added || removed) return t(added && removed ? "RdMMew" : added ? "4GQqs8" : "8mQ6x0");
}

export function roleSummary({ changes }: AuditLog): string | undefined {
  const names = (key: string) => changes.filter((change) => change.key === key)
    .flatMap(({ new_value }) => Array.isArray(new_value) ? new_value.map((role: { name: string }) => role.name) : []).join(", ");
  const added = names("$add"), removed = names("$remove");
  if (added && removed) return t("tZw1EW", { roleNamesAdded: added, roleNamesRemoved: removed });
  return added ? t("/mTqt5", { roleNames: added }) : removed ? t("Wk4pAJ", { roleNames: removed }) : undefined;
}
