import { shallow } from "zustand/shallow";
import { ExtensionService } from "@/platform/native";
import type { Unsubscribe } from "./api";
import { applyHooks, onHookChange } from "./hooks";

export const ACCOUNT_LIMIT = 5;
const IDLE_MINUTES = 10;
const standard = { idleAfter: IDLE_MINUTES * 60, stayIdle: false, accountLimit: ACCOUNT_LIMIT, streamUnlocked: false };
let sent = standard, wanted = standard;
let sending = false;

const seconds = (minutes: number) => Number.isFinite(minutes) ? Math.max(0, Math.round(minutes * 60)) : 0;

const accounts = (limit: number) => Number.isFinite(limit) ? Math.max(ACCOUNT_LIMIT, Math.round(limit)) : limit > 0 ? Number.MAX_SAFE_INTEGER : ACCOUNT_LIMIT;

async function send(next: typeof standard): Promise<void> {
  wanted = next;
  if (sending) return;
  sending = true;
  while (!shallow(sent, wanted)) {
    sent = wanted;
    await ExtensionService.setClientOptions(sent).catch((error: unknown) => console.error("[extensions] client options", error));
  }
  sending = false;
}

export function watchClientOptions(): Unsubscribe {
  const update = () => void send({
    idleAfter: seconds(applyHooks("presence.idleAfter", IDLE_MINUTES)),
    stayIdle: !applyHooks("presence.leaveIdle", true),
    accountLimit: accounts(applyHooks("accounts.limit", ACCOUNT_LIMIT)),
    streamUnlocked: applyHooks("stream.unlocked", false),
  });
  update();
  return onHookChange(update);
}
