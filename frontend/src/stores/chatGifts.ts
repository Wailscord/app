import { DiscordService } from "@/platform/native";
import { previewGiftDetails, type GiftDetails } from "./actions/giftRedemption";
import { DiscordAPIError, responseInSession } from "./actions/messages";
import { queueCodedLink, visibleLinkLookups } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";

export type ChatGift = GiftDetails | "inactive" | "unsupported" | "failed" | "limited";
interface Preview { viewers: number; uses: number; value?: ChatGift }
const pending = visibleLinkLookups();
const initial = () => ({ v: 0, entries: new Map<string, Preview>() });
const store = defineStore(initial);
export const chatGift = (code: string) => store.getState().entries.get(code)?.value;
export const useChatGift = (code: string) => store(() => chatGift(code));
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => store.setState(initial(), true));

function publish(entry: Preview, value: ChatGift) {
  if (typeof value !== "string") {
    entry.uses = Math.max(entry.uses, value.uses);
    if (entry.uses > value.uses) value = { ...value, uses: entry.uses, claimed: entry.uses >= value.maxUses };
  }
  entry.value = value;
  touch(store);
}
function rejection(reason: unknown): ChatGift {
  if (reason instanceof DiscordAPIError) {
    if (reason.status === 429) return "limited";
    if (reason.code === 50283) return "unsupported";
    if (reason.status === 404 || reason.code === 10038) return "inactive";
  }
  return "failed";
}

function load(code: string, agreement: boolean, entry: Preview, visible: () => boolean) {
  return pending.watch(code, visible, async (signal, current) => {
    let value: ChatGift | undefined;
    try {
      value = await queueCodedLink(signal, async () => {
        if (!current()) return;
        const result = await responseInSession(DiscordService.request<unknown>("GET", `/entitlements/gift-codes/${code}`, {
          with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: [String(agreement)],
        }));
        if (result.status !== 200 || !current()) return "failed" as const;
        return previewGiftDetails(result.body, code);
      });
    } catch (reason) { value = rejection(reason); }
    if (value && current() && !entry.value) publish(entry, value);
  });
}

export function watchChatGift(code: string, agreement: boolean, visible: () => boolean) {
  if (!/^[a-z0-9]{1,128}$/i.test(code) || !visible()) return;
  const { entries } = store.getState();
  let entry = entries.get(code);
  if (!entry) { entry = { viewers: 0, uses: 0 }; entries.set(code, entry); }
  entry.viewers++;
  const stop = entry.value ? undefined : load(code, agreement, entry, visible);
  return () => {
    stop?.();
    if (--entry.viewers === 0) {
      entries.delete(code);
      if (entry.value && store.getState().entries === entries) touch(store);
    }
  };
}

export function retryChatGift(code: string) {
  const entry = store.getState().entries.get(code);
  if (!entry || entry.value !== "failed" && entry.value !== "limited") return;
  entry.value = undefined;
  touch(store);
}
export function revokeChatGift(code: string) {
  const entry = store.getState().entries.get(code);
  if (!entry) return;
  pending.cancel(code);
  publish(entry, "inactive");
}
on<{ code: string }>("GIFT_CODE_DELETE", ({ code }) => revokeChatGift(code));
on<{ code: string; uses: number }>("GIFT_CODE_UPDATE", ({ code, uses }) => {
  const entry = store.getState().entries.get(code);
  if (!entry || !Number.isSafeInteger(uses) || uses <= entry.uses) return;
  entry.uses = uses;
  if (typeof entry.value === "object") publish(entry, entry.value);
});

export function finishGiftClaim(code: string, reason?: unknown) {
  const entry = store.getState().entries.get(code);
  if (!entry || entry.value === "inactive") return;
  if (reason instanceof DiscordAPIError && reason.code === 10038) return revokeChatGift(code);
  const gift = entry.value;
  if (typeof gift !== "object") return;
  if (reason instanceof DiscordAPIError && reason.code === 50050) {
    publish(entry, { ...gift, claimed: true, uses: gift.maxUses });
  } else if (reason === undefined || reason instanceof DiscordAPIError && reason.code === 50051) {
    publish(entry, { ...gift, redeemed: true, claimed: gift.maxUses === 1 || gift.claimed, uses: Math.max(1, gift.uses) });
  }
}
