import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineStore, readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import type { ReadyPayload } from "@/stores/normalize";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { projectGuild, useProjectGuildOrder, type Project } from "./projects";

const collapseKey = (account: string) => `ConjureProjectGroupsCollapse:${account}`;
const useListState = defineStore(() => ({ v: 0, collapsed: {} as Record<string, boolean>, scrollTop: 0 }));

on<ReadyPayload>("READY", ({ user }) => {
  useListState.setState({ collapsed: readJSON(collapseKey(user.id), {}) ?? {} });
});

export function useProjectGroup(key: string, searching: boolean) {
  const account = useUserStore((state) => state.currentUserId);
  const saved = useListState((state) => state.collapsed[key] ?? key === "collaborating");
  const [toggled, setToggled] = useState(false);
  useEffect(() => { if (!searching) setToggled(false); }, [searching]);
  const collapsed = saved && (!searching || toggled);
  function toggle() {
    if (!account || account !== getCurrentUserId()) return;
    const next = { ...useListState.getState().collapsed, [key]: !collapsed };
    useListState.setState({ collapsed: next });
    writeJSON(collapseKey(account), next);
    if (searching) setToggled(true);
  }
  return { collapsed, toggle };
}

export function useProjectScroll(ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!ready || !node) return;
    const account = getCurrentUserId();
    node.scrollTop = useListState.getState().scrollTop;
    let top = node.scrollTop;
    const remember = () => { top = node.scrollTop; };
    node.addEventListener("scroll", remember, { passive: true });
    return () => {
      node.removeEventListener("scroll", remember);
      if (account && account === getCurrentUserId()) useListState.setState({ scrollTop: top });
    };
  }, [ready]);
  return ref;
}

export function useActiveProjectIds(rows: readonly Project[]) {
  const preferences = useUserSetting(() => setting("conjure", "projects") as Record<string, { muted?: boolean }> | undefined);
  const current = useMemo(() => {
    const ids = new Set<string>();
    for (const project of rows) {
      if ((project.running || project.unread) && preferences?.[project.id]?.muted !== true) ids.add(project.id);
    }
    return ids;
  }, [rows, preferences]);
  const [active, setActive] = useState(current);
  const timers = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const pending = timers.current;
    let next: Set<string> | undefined;
    for (const id of current) {
      if (!active.has(id)) (next ??= new Set(active)).add(id);
      if (pending.has(id)) {
        window.clearTimeout(pending.get(id));
        pending.delete(id);
      }
    }
    if (next) setActive(next);
    for (const id of active) {
      if (current.has(id) || pending.has(id)) continue;
      pending.set(id, window.setTimeout(() => {
        pending.delete(id);
        setActive((previous) => {
          const remaining = new Set(previous);
          remaining.delete(id);
          return remaining;
        });
      }, 5000));
    }
  }, [current, active]);
  useLayoutEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);
  return active;
}

const unchanged = (name: string) => name;
export function useProjectText() {
  return useStreamerMode(hideInstantInvites) ? redactInvites : unchanged;
}

export function useProjectGroups(rows: readonly Project[], query: string, activeIds?: ReadonlySet<string>) {
  const text = useProjectText();
  const order = useProjectGuildOrder();
  const rank = useMemo(() => new Map(order.map((id, index) => [id, index])), [order]);
  const search = query.trim().toLocaleLowerCase();
  return useMemo(() => {
    const active: Project[] = [], personal: Project[] = [], collaborating: Project[] = [];
    const groups = new Map<string, Project[]>();
    for (const project of rows) {
      if (search && !text(project.name).toLocaleLowerCase().includes(search)) continue;
      const guildId = projectGuild(project);
      if (activeIds?.has(project.id)) active.push(project);
      else if (guildId) {
        const group = groups.get(guildId);
        if (group) group.push(project);
        else groups.set(guildId, [project]);
      } else if (activeIds && !project.owned) collaborating.push(project);
      else personal.push(project);
    }
    const servers = Array.from(groups).sort(([a], [b]) => (rank.get(a) ?? rank.size) - (rank.get(b) ?? rank.size));
    return { active, personal, collaborating, servers, searching: search !== "" };
  }, [rows, activeIds, rank, search, text]);
}
