import type { CurrentUser } from "@/discord/types";
import type { SavedAccount } from "../types";

export function fixtureAccounts(users: CurrentUser[]) {
  const params = new URLSearchParams(globalThis.location?.search);
  const mode = params.get("accounts");
  const stage = params.get("stage");
  const signedOut = stage === "login" || stage === "update-gate";
  const count = mode === "invalid" ? 2 : Number(mode) || (signedOut ? 0 : 1);
  const storage = params.has("mock") ? globalThis.sessionStorage : undefined;
  const key = `wailscord.mock.accounts:${mode ?? ""}:${stage ?? ""}`;
  const stored = storage?.getItem(key)?.split(",");
  const saved = stored ? users.filter((u) => stored.includes(u.id, 2)) : users.slice(0, Math.max(0, count));
  let expired = mode === "invalid" && (!stored || stored[1] === users[1].id) ? users[1].id : "";
  const active = stored ? saved.find((u) => u.id === stored[0]) : signedOut ? undefined : saved[0];
  const me = active ?? users[0];

  function persist(current: string) {
    storage?.setItem(key, [current, expired, ...saved.map((u) => u.id)].join(","));
  }

  function target(id: unknown) {
    const user = saved.find((u) => u.id === id);
    if (!user) throw new Error("Account is no longer saved.");
    return user;
  }

  return {
    me,
    primary: me === users[0],
    restoredStage: stored ? active ? "connected" : "login" : undefined,
    list(): SavedAccount[] {
      return saved.map(({ id, username, discriminator, avatar }) => ({ id, username, discriminator, avatar, invalid: id === expired }));
    },
    next() {
      const user = users.find((u) => u.id === expired || !saved.includes(u));
      if (!user) throw new Error("You can only have 5 accounts.");
      return user;
    },
    add(user: CurrentUser) {
      if (!saved.includes(user)) saved.push(user);
      if (expired === user.id) expired = "";
      if (mode || stored || user !== me) persist(user.id);
    },
    switchTo(id: unknown) {
      const user = target(id);
      if (user.id === expired) throw new Error("Session expired. Log in again.");
      persist(user.id);
    },
    remove(current: string, id: unknown) {
      const user = target(id);
      saved.splice(saved.indexOf(user), 1);
      if (user.id === expired) expired = "";
      if (mode || stored || saved.length) persist(current === id ? "" : current);
    },
  } as const;
}
