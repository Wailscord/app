import { useMemo, useSyncExternalStore } from "react";
import { canStyleTyping, defaultTypingStyle, extraTypingPresets, readTypingStyle, sameTypingStyle, typingExperiment,
  typingStyleBody, type TypingStyle } from "@/discord/typingStyle";
import type { CurrentUser } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "../dispatcher";
import { getUserExperimentBucket, useExperimentStore } from "../experiments";
import { useGuildStore } from "../guild";
import { useLurkingStore } from "../lurking";
import { useMemberStore } from "../member";
import { usableTypingEmoji } from "../typingEmoji";
import { getCurrentUser, useUserStore } from "../user";
import { requestInSession } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { useEmojiPacks } from "../emojiPacks";

const editor = murmurhash3(typingExperiment), presets = murmurhash3(extraTypingPresets);
const canSet = () => getUserExperimentBucket(editor) === 1;

function selectable(value: TypingStyle | null, saved: TypingStyle | null) {
  return !value || (value.typing_suggestion <= 7 || value.typing_suggestion === saved?.typing_suggestion || getUserExperimentBucket(presets) === 1) &&
    value.emojis.every((emoji) => !("custom_emoji_id" in emoji) || usableTypingEmoji(emoji.custom_emoji_id));
}

async function patch(value: TypingStyle | null, signal: AbortSignal) {
  const session = privatePanelSession(() => {
    const user = getCurrentUser();
    return canSet() && canStyleTyping(user) && selectable(value, readTypingStyle(user?.typing_indicator_style));
  });
  const { status, body } = await requestInSession<Partial<CurrentUser>>("PATCH", "/users/@me",
    { typing_indicator_style: value }, undefined, undefined, signal, session.assertCurrent);
  signal.throwIfAborted();
  session.assertCurrent();
  const result = body?.typing_indicator_style;
  if (status !== 200 || body?.id !== session.account || result === undefined || (value === null ? result !== null :
    !sameTypingStyle(typingStyleBody(result), value))) throw new Error("Unconfirmed typing indicator style");
  emit("USER_UPDATE", { id: session.account, typing_indicator_style: readTypingStyle(result) });
}

let active: TypingStyleQueue | undefined;

class TypingStyleQueue {
  readonly #auth = useUserStore.getState().authSession;
  readonly #account = useUserStore.getState().currentUserId;
  readonly #generation = useLurkingStore.getState().generation;
  readonly #session = useLurkingStore.getState().sessionId;
  readonly #listeners = new Set<() => void>();
  #unsubscribe: (() => void)[] = [];
  #raw = getCurrentUser()?.typing_indicator_style;
  #saved = readTypingStyle(this.#raw);
  #writable = canSet() && canStyleTyping(getCurrentUser());
  #timer?: ReturnType<typeof setTimeout>;
  #queued?: TypingStyle | null;
  #sending?: { value: TypingStyle | null; controller: AbortController };

  current() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    return user.currentUserId === this.#account && user.authSession === this.#auth &&
      gateway.generation === this.#generation && gateway.sessionId === this.#session;
  }

  #change = (style: TypingStyle) => {
    if (!this.#listeners.size || !this.current() || !canSet()) return;
    this.#discard();
    let value: TypingStyle | null;
    try { value = typingStyleBody(style); }
    catch { this.#display(this.#saved, true); return; }
    if (!selectable(value, this.#saved)) { this.#display(this.#saved, true); return; }
    if (canStyleTyping(getCurrentUser())) {
      if (!this.#auth || !useLurkingStore.getState().connected) { this.#display(this.#saved, true); return; }
      const target = this.#sending && !this.#sending.controller.signal.aborted ? this.#sending.value : this.#saved;
      if (!sameTypingStyle(value, target)) {
        this.#queued = value;
        this.#timer = setTimeout(this.#flush, 2000);
      }
    }
    this.#display(style);
  };

  #snapshot = { style: this.#saved ?? defaultTypingStyle, failed: false, change: this.#change };
  getSnapshot = () => this.#snapshot;

  #display(style: TypingStyle | null, failed = false) {
    this.#snapshot = { style: style ?? defaultTypingStyle, failed, change: this.#change };
    for (const listener of this.#listeners) listener();
  }

  #discard() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#queued = undefined;
  }

  #sync = () => {
    if (!this.current()) {
      this.#discard();
      this.#sending?.controller.abort();
      this.#release();
      this.#display(null);
      return;
    }
    const user = getCurrentUser();
    const raw = user?.typing_indicator_style;
    const refreshed = raw !== this.#raw;
    const saved = refreshed ? readTypingStyle(raw) : this.#saved;
    const writable = canSet() && canStyleTyping(user);
    const replaced = refreshed && !sameTypingStyle(saved, this.#saved);
    const changedAccess = writable !== this.#writable;
    this.#raw = raw;
    this.#saved = saved;
    this.#writable = writable;

    const sending = this.#sending;
    if (changedAccess || replaced) {
      const echo = sending && !sending.controller.signal.aborted && sameTypingStyle(sending.value, saved);
      const denied = changedAccess && (this.#queued !== undefined || !!sending && !sending.controller.signal.aborted);
      if (changedAccess || !echo) this.#discard();
      sending?.controller.abort();
      if (this.#queued === undefined) this.#display(saved, denied);
    } else if (refreshed && !sending && this.#queued === undefined && sameTypingStyle(this.#snapshot.style, saved)) {
      this.#display(saved, this.#snapshot.failed);
    }
    this.#checkSelections();
  };

  #checkSelections = () => {
    const sending = this.#sending, saved = this.#saved;
    if (sending && !sending.controller.signal.aborted && !selectable(sending.value, saved)) {
      sending.controller.abort();
      if (this.#queued === undefined) this.#display(saved, true);
    }
    if (this.#queued !== undefined && !selectable(this.#queued, saved)) {
      this.#discard();
      this.#display(saved, true);
    }
  };

  #flush = async () => {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#sending || this.#queued === undefined) return;
    const value = this.#queued;
    this.#queued = undefined;
    if (!this.current() || sameTypingStyle(value, this.#saved)) return;
    const controller = new AbortController();
    this.#sending = { value, controller };
    try {
      await patch(value, controller.signal);
    } catch {
      if (!controller.signal.aborted && this.#queued === undefined) this.#display(this.#saved, true);
    } finally {
      this.#sending = undefined;
      if (this.#timer === undefined && this.#queued !== undefined) void this.#flush();
      this.#release();
    }
  };

  #release() {
    if ((this.#listeners.size || this.#sending) && this.current()) return;
    for (const off of this.#unsubscribe) off();
    this.#unsubscribe = [];
    if (active === this) active = undefined;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    if (!this.#unsubscribe.length && this.current()) {
      active = this;
      this.#unsubscribe = [
        useUserStore.subscribe(this.#sync), useLurkingStore.subscribe(this.#sync), useExperimentStore.subscribe(this.#sync),
        useGuildStore.subscribe(this.#checkSelections), useMemberStore.subscribe(this.#checkSelections), useEmojiPacks.subscribe(this.#checkSelections),
      ];
      this.#sync();
    }
    return () => {
      this.#listeners.delete(listener);
      if (!this.#listeners.size) {
        void this.#flush();
        this.#release();
      }
    };
  };
}

export function typingStyleDraft() {
  return active?.current() ? active : new TypingStyleQueue();
}

export function useTypingStyleDraft() {
  const auth = useUserStore((state) => state.authSession);
  const generation = useLurkingStore((state) => state.generation);
  const session = useLurkingStore((state) => state.sessionId);
  const draft = useMemo(typingStyleDraft, [auth, generation, session]);
  return useSyncExternalStore(draft.subscribe, draft.getSnapshot, draft.getSnapshot);
}
