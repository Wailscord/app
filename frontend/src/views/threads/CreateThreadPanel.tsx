import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Checkbox, ConfirmModal, Scroller, Text, TextInput } from "@/components/common";
import { announce } from "@/components/common/announce";
import { messageLengthLimit } from "@/discord/nitroPerk";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ThreadIcon, ThreadLockIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { getRoute, navigate, threadPath } from "@/router";
import { can, getChannel, getCurrentUser, getCurrentUserId, getGuild, getMessage, setDraft, useCan, useChannel, useCurrentUser, useDraft } from "@/stores";
import { sendMessage, startTyping, stopTyping } from "@/stores/actions";
import { createThread } from "@/stores/actions/creation";
import { ActionError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { Permissions } from "@/utils";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { outgoingContent } from "@/views/composer/content";
import { showMessageLimit } from "@/views/composer/MessageLength";
import { useComposerStore } from "@/views/composer/store";
import { submitDraft } from "@/views/composer/submit";
import { UploadArea, useDragUpload } from "@/views/composer/Uploads";
import { fileLimitMB } from "@/views/forum/files";
import { showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { useUIState, type ThreadOrigin } from "@/views/uiState";
import { threadCreationRights, threadDraft, visibleThread } from "./browser";
import { ThreadMessageInput, type FirstMessage } from "./ThreadMessageInput";
import { threadNameFromMessage } from "./threadName";
import "./threads.css";

const close = (channelId: string) => {
  setDraft(threadDraft(channelId), "");
  useUIState.getState().setSidePanel(channelId, undefined);
};

function confirmExit(channelId: string) {
  openModal((done) => <ConfirmModal title={t("6kDZh1")} confirmText={t("7WGI4H")} cancelText={t("olcKd/")} variant="danger"
    onClose={done} onConfirm={() => close(channelId)}>{t("NgS9jX")}</ConfirmModal>);
}

async function finish(channel: Channel, account: string, thread: Channel, { content, sticker }: FirstMessage, tray: string) {
  if (getCurrentUserId() !== account || !channel.guild_id) return;
  const created = getChannel(thread.id);
  announce(t("XkUoBb"));
  if (!visibleThread(created, channel.guild_id, channel.id)) return void showToast(t("/YzI63"), { kind: "error" });
  setDraft(threadDraft(channel.id), "");
  const route = getRoute();
  if (route.name === "channel" && (route.channelId === channel.id || getChannel(route.channelId)?.parent_id === channel.id)) {
    navigate(threadPath(channel.guild_id, channel.id, thread.id));
  }
  const files = useComposerStore.getState().uploads[tray]?.length;
  if (!content && !files && !sticker) return;
  if (files) useComposerStore.getState().moveUploads(tray, thread.id);
  if (!can(Permissions.SEND_MESSAGES_IN_THREADS, created)) {
    setDraft(thread.id, content);
    return void showToast(t("IYKTTc"), { kind: "error" });
  }
  if (files) {
    setDraft(thread.id, content);
    if (sticker) useComposerStore.getState().attachSticker(thread.id, sticker);
    await submitDraft(created);
    return;
  }
  await sendMessage(thread.id, outgoingContent(content, channel.guild_id, { channelId: thread.id }), { location: "thread_creation", stickers: sticker && [sticker] });
}

function useFirstFiles(channel: Channel | undefined, enabled: boolean) {
  const id = channel?.id ?? "";
  const tray = threadDraft(id);
  const root = useRef<HTMLFormElement>(null);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const count = useComposerStore((s) => s.uploads[tray]?.length ?? 0);
  const add = useCallback((files: File[]) => {
    const live = getChannel(id);
    if (!live || !can(Permissions.ATTACH_FILES, live)) return;
    useComposerStore.getState().addUploads(tray, files, fileLimitMB(getCurrentUser()?.premium_type, getGuild(live.guild_id)));
  }, [id, tray]);
  const dragging = useDragUpload(root, enabled, add);
  useEffect(() => { setPanel(root.current?.parentElement ?? null); }, [id]);
  useEffect(() => () => useComposerStore.getState().clearUploads(tray), [tray]);
  return { tray, root, panel, picker, count, add, dragging };
}

export function CreateThreadPanel({ channelId, origin, account }: { channelId: string; origin?: ThreadOrigin; account: string }) {
  const channel = useChannel(channelId);
  const [name, setName] = useState("");
  const message = useDraft(threadDraft(channelId));
  const setMessage = (value: string) => setDraft(threadDraft(channelId), value);
  const source = origin != null && "messageId" in origin ? getMessage(channelId, origin.messageId) : undefined;
  const fromMessage = origin != null && "messageId" in origin;
  const rights = useAccess(() => channel && threadCreationRights(channel, fromMessage));
  const [isPrivate, setPrivate] = useState(rights === "private");
  const [state, setState] = useState<{ busy?: boolean; name?: string; message?: string; error?: string }>({});
  const canCreate = rights === "both" || rights === (isPrivate ? "private" : "public");
  const canSend = useCan(Permissions.SEND_MESSAGES_IN_THREADS, channel);
  const canAttach = useCan(Permissions.ATTACH_FILES, channel) && canSend;
  const files = useFirstFiles(channel, canAttach && !state.busy);
  const me = useCurrentUser();
  const maxLength = messageLengthLimit(me?.premium_type);
  useEffect(() => { if (me?.id !== account) useUIState.getState().setSidePanel(channelId, undefined); }, [me?.id, account, channelId]);
  if (!channel || me?.id !== account) return null;
  const suggested = threadNameFromMessage(source);
  async function submit(expression?: FirstMessage) {
    if (!channel || state.busy || !canCreate || getCurrentUserId() !== account) return;
    const first = expression ?? { content: message.trim(), sticker: useComposerStore.getState().stickers[files.tray] };
    const empty = !first.content && !first.sticker && !files.count;
    const problems = { name: !fromMessage && !name.trim() ? t("uXA573") : undefined, message: canSend && empty ? t("kesTVT") : undefined };
    if (problems.name || problems.message) return setState(problems);
    if (first.content.length > maxLength) return showMessageLimit(channel, first.content.length, maxLength, false);
    setState({ busy: true });
    try {
      const thread = await createThread(channel, name.trim() || suggested || t("7Xm5QI"), fromMessage ? origin : { isPrivate, ...origin });
      await finish(channel, account, thread, first, files.tray);
    } catch (reason) {
      if (reason instanceof ActionError) showActionError(reason);
      setState({ error: reason instanceof ActionError ? undefined : reason instanceof Error ? reason.message : String(reason) });
    }
  }
  const Icon = isPrivate ? ThreadLockIcon : ThreadIcon;
  return <section className="threadPanel" aria-label={t("rBIGBL")}>
    <header className="threadHeader">
      <ThreadIcon size="refresh_sm" />
      <Text variant="body-md/medium" color="text-strong" className="threadTitle">{t("4WNcpu")}</Text>
      <HeaderIcon icon={XSmallIcon} label={t("cpT0Cq")} onClick={() => name.trim() || message.trim() || files.count ? confirmExit(channelId) : close(channelId)} />
    </header>
    {canAttach && <UploadArea container={files.panel} title={t("gUx4eu")} instructions={t("lpgkzq")} dragging={files.dragging} />}
    <form ref={files.root} className="threadCreate" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <Scroller className="threadCreate-fields">
        <span className="threadCreate-icon"><Icon size="lg" /></span>
        <TextInput autoFocus label={t(fromMessage ? "JPvIiL" : "j3XWjD")} placeholder={suggested || t("Nb2/RE")} maxLength={100} value={name} disabled={state.busy}
          error={state.name} onChange={(value) => {
            setName(value);
            setState({ ...state, name: undefined });
            if (value) startTyping(channelId);
            else stopTyping(channelId);
          }} onBlur={() => setName(name.trim())} />
        {!fromMessage && (rights === "both" || rights === "private" || isPrivate) && <div role="group" className="threadCreate-private" aria-label={t("F1zyvU")}>
          <Text variant="body-md/medium" color="text-strong">{t("F1zyvU")}</Text>
          <Checkbox checked={isPrivate} onChange={setPrivate} disabled={rights === "private" && isPrivate}>{t("TRPp3g")}</Checkbox>
          {isPrivate && <Text variant="body-sm/normal" color="text-muted">{t("EWXycz")}</Text>}
        </div>}
        {source && <div inert><MessagePreview message={source} channel={channel} rich /></div>}
      </Scroller>
      {(!canCreate || state.error) && <Text role="alert" color="text-feedback-critical">{state.error ?? t("/YzI63")}</Text>}
      {canAttach && <input hidden multiple type="file" ref={files.picker} onChange={(event) => {
        files.add([...(event.currentTarget.files ?? [])]);
        event.currentTarget.value = "";
      }} />}
      {state.message && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{state.message}</Text>}
      {canSend && <ThreadMessageInput channel={channel} tray={files.tray} value={message} maxLength={maxLength} disabled={!!state.busy} invalid={!!state.message}
        onChange={(value) => {
          setMessage(value);
          setState({ ...state, message: undefined });
          if (value) startTyping(channelId);
          else stopTyping(channelId);
        }}
        onSubmit={(first) => void submit(first)}
        addFiles={canAttach ? files.add : undefined} pickFiles={canAttach ? () => files.picker.current?.click() : undefined} />}
      {!canSend && <Button type="submit" disabled={!canCreate} submitting={state.busy}>{t("rBIGBL")}</Button>}
    </form>
  </section>;
}
