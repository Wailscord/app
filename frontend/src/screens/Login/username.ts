import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import type { UsernameCheck } from "@/platform/types";

export type UsernameHint = { kind: "available" | "error" | "limited"; message: string };

const checks = new Map<string, { check: UsernameCheck; expires: number }>();
const maxChecks = 100, lifetime = 60_000;
let limitedUntil = 0;

function remember(username: string, check: UsernameCheck, duration = lifetime) {
  checks.delete(username);
  checks.set(username, { check, expires: Date.now() + duration });
  for (const oldest of checks.keys()) {
    if (checks.size <= maxChecks) break;
    checks.delete(oldest);
  }
}

function localError(username: string) {
  if (!/^[A-Za-z0-9_.]*$/.test(username)) return t("z7c4bP");
  if (username.includes("..")) return t("C7G+gr");
  if (username.length < 2 || username.length > 32) return t("IpijXA", { minNum: 2, maxNum: 32 });
}

function hint({ taken, error, retryAfter }: UsernameCheck): UsernameHint {
  if (retryAfter) return { kind: "limited", message: t("T15lqn") };
  if (error) return { kind: "error", message: error };
  return taken ? { kind: "error", message: t("mCrAUb") } : { kind: "available", message: t("PgfBSx") };
}

async function check(username: string): Promise<UsernameHint | undefined> {
  const error = localError(username);
  if (error) return { kind: "error", message: error };
  const known = checks.get(username);
  if (known && known.expires > Date.now()) return hint(known.check);
  if (limitedUntil > Date.now()) return hint({ taken: false, retryAfter: 1 });
  const result = await AppService.checkUsername(username).catch(() => undefined);
  if (!result) return;
  const wait = (result.retryAfter ?? 0) * 1000;
  if (wait) limitedUntil = Date.now() + wait;
  remember(username, result, wait || undefined);
  return hint(result);
}

export function useUsernameHint(username: string): UsernameHint | undefined {
  const [shown, setShown] = useState<UsernameHint>();
  useEffect(() => {
    if (!username) { setShown(undefined); return; }
    let current = true;
    const timer = setTimeout(() => void check(username).then((next) => { if (current && next) setShown(next); }), 800);
    return () => { current = false; clearTimeout(timer); };
  }, [username]);
  return shown;
}

export async function suggestUsername(globalName: string): Promise<string | undefined> {
  const username = await AppService.suggestUsername(globalName).catch(() => "");
  if (username) remember(username, { taken: false });
  return username || undefined;
}
