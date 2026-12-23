import { snowflake } from "@/utils/snowflake";

export interface RoleRequirement {
  connection_type: string;
  connection_metadata_field?: string;
  operator?: number;
  value?: string;
  application_id?: string;
  identity_connected_account_type?: string;
  identity_auth_required_scopes?: string[];
}

function requirement(input: unknown): RoleRequirement | null {
  if (!input || typeof input !== "object") return null;
  const { connection_type: type, connection_metadata_field: field, operator, value, application_id: app,
    identity_connected_account_type: provider, identity_auth_required_scopes: scopes } = input as Record<string, unknown>;
  if (typeof type !== "string" || !type.trim()) return null;
  const rule: RoleRequirement = { connection_type: type };
  if (type === "application" || type === "application_identity") {
    if (!snowflake(app)) return null;
    rule.application_id = app;
  } else if (app != null) return null;
  if (field != null || operator != null || value != null) {
    if (typeof field !== "string" || !field || typeof operator !== "number" || !Number.isInteger(operator) ||
      typeof value !== "string" || !value) return null;
    rule.connection_metadata_field = field;
    rule.operator = operator;
    rule.value = value;
  }
  if (provider != null || scopes != null) {
    if (type !== "application_identity" || typeof provider !== "string" || !provider || !Array.isArray(scopes) ||
      !scopes.every((s) => typeof s === "string" && !!s)) return null;
    rule.identity_connected_account_type = provider;
    rule.identity_auth_required_scopes = scopes;
  }
  return rule;
}

export function roleRequirements(input: unknown): RoleRequirement[][] | null {
  if (!Array.isArray(input)) return null;
  const groups: RoleRequirement[][] = [];
  for (const group of input) {
    if (!Array.isArray(group) || !group.length) return null;
    const rules: RoleRequirement[] = [];
    for (const item of group) {
      const rule = requirement(item);
      if (!rule) return null;
      rules.push(rule);
    }
    groups.push(rules);
  }
  return groups;
}

export const MAX_LINK_REQUIREMENTS = 10;
export const linkKey = (rule: RoleRequirement) => `${rule.connection_type}:${rule.application_id ?? ""}`;
export type LinkRules = RoleRequirement[][];

export function sameRequirement(a: RoleRequirement, b: RoleRequirement) {
  const scopes = a.identity_auth_required_scopes;
  return a.connection_type === b.connection_type && a.application_id === b.application_id && a.operator === b.operator &&
    a.connection_metadata_field === b.connection_metadata_field && a.value === b.value &&
    a.identity_connected_account_type === b.identity_connected_account_type && scopes?.length === b.identity_auth_required_scopes?.length &&
    (!scopes || scopes.every((scope, index) => scope === b.identity_auth_required_scopes?.[index]));
}

export function sameRules(a: LinkRules | null, b: LinkRules) {
  return a != null && a.length === b.length && a.every((group, i) => group.length === b[i].length &&
    group.every((rule, j) => sameRequirement(rule, b[i][j])));
}

export function groupLinks(rules: LinkRules, mode: "any" | "all"): LinkRules {
  if (!rules.length) return [];
  if (mode === "all") return [rules.flat()];
  const groups = new Map<string, RoleRequirement[]>();
  for (const group of rules) for (const rule of group) {
    const key = linkKey(rule);
    const existing = groups.get(key);
    if (existing) existing.push(rule);
    else groups.set(key, [rule]);
  }
  return Array.from(groups.values());
}
