import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, Spinner, Text, Tooltip, cx } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { Channel, StickerItem } from "@/discord/types";
import { BookCheckIcon, ChatIcon, CircleXIcon, EyeIcon, EyeSlashIcon, MagnifyingGlassIcon, PencilIcon } from "@/icons";
import { t } from "@/i18n";
import { can, getChannel, useCan, useCurrentUser, useGuild } from "@/stores";
import { useForumPostCooldown } from "@/stores/actions/channels";
import { cleanTitle } from "@/stores/actions/forumCreate";
import { ActionError, DiscordAPIError, messageContent } from "@/stores/actions/messages";
import { isModeratorReportChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { GAME_INVITES, requiresTag } from "@/stores/forum";
import { canPostExpression } from "@/stores/stickerAccess";
import { Permissions } from "@/utils/permissions";
import { currentEmojiPackScope, useEmojiPackScope } from "@/views/chat/emojiPackTarget";
import { CharacterCount, showLongerMessages, showMessageLimit } from "@/views/composer/MessageLength";
import { UploadArea, UploadFeedback, useDragUpload } from "@/views/composer/Uploads";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { messageFile, outgoingContent } from "@/views/composer/content";
import type { EditorHandle } from "@/views/composer/editor/Editor";
import { useComposerStore } from "@/views/composer/store";
import { showActionError } from "@/views/menus/alert";
import { recordStickerUse } from "@/views/expression/pickerSettings";
import { useUIState } from "@/views/uiState";
import { ComposerTags, Guidelines, PostSlowmode } from "./PostControls";
import { PostEditor, PostExpressions } from "./PostEditor";
import { PostMediaButton, PostMediaStrip } from "./PostMedia";
import { usePostDraft } from "./draft";
import { useFileLimitMB } from "./files";
import { submitPost } from "./submitPost";
import "./postComposer.css";

interface Props {
  channel: Channel;
  search: string;
  result?: { name: string; loading: boolean; count: number };
  onSearch(term: string, immediate?: boolean): void;
}

type PostProblem = { field?: "title" | "body"; message: string };
function postProblem(error: unknown): PostProblem {
  if (error instanceof DiscordAPIError) {
    if (error.code === 200001) return { field: "title", message: error.message };
    if (error.code === 200000) return { field: "body", message: error.message };
    const fields = error.body.errors;
    if (error.code === 50035 && fields && typeof fields === "object" && "name" in fields) {
      return { field: "title", message: t("71wuR0") };
    }
  }
  return { message: error instanceof Error ? error.message : t("4P+Xgt") };
}

function usePostForm(props: Props) {
  const { channel, search, onSearch } = props;
  const account = useCurrentUser();
  const guild = useGuild(channel.guild_id);
  const scope = useEmojiPackScope(channel.id, channel.guild_id);
  const game = !!((channel.flags ?? 0) & GAME_INVITES);
  const eligible = useAccess(() => canPostExpression(getChannel(channel.id)));
  const writable = !!scope && eligible && !game && !isModeratorReportChannel(channel);
  const canAttach = useCan(Permissions.ATTACH_FILES, channel) && writable;
  const maxMB = useFileLimitMB(account?.premium_type, guild);
  const limit = messageLengthLimit(account?.premium_type);
  const cooldown = useForumPostCooldown(channel);
  const post = usePostDraft(account?.id ?? "", channel);
  const { key: tray, draft, uploads, body, hasBody } = post;
  const { sticker, sending = false } = draft;
  const [expanded, setExpanded] = useState(writable && hasBody);
  const [started, setStarted] = useState(expanded);
  const [focused, setFocused] = useState(false);
  const [preview, setPreview] = useState(false);
  const [guidelines, setGuidelines] = useState(false);
  const [problem, setProblem] = useState<PostProblem>();
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<EditorHandle>(null);
  const upload = useRef<HTMLInputElement>(null);
  const focus = useRef<"title" | "body" | null>(null);
  const seen = `formGuidelinesStorageKey:${account?.id}:${channel.id}`;
  const open = expanded && writable;
  const name = writable ? draft.name : search;
  const resume = writable && (hasBody || started && !!name);
  const hasText = !!body.trim();
  const hasMessage = !!(hasText || sticker || uploads?.length);
  const canPreview = !!(name.trim() && hasText);
  const manage = useCan(Permissions.MANAGE_THREADS, channel);
  const tags = useMemo(() => channel.available_tags?.filter((tag) => !tag.moderated || manage) ?? [], [channel.available_tags, manage]);
  const applied = useMemo(() => draft.tags.filter((id) => tags.some((tag) => tag.id === id)), [draft.tags, tags]);
  const missingTag = requiresTag(channel) && !applied.length;
  const valid = !!name.trim() && hasMessage && !missingTag;
  const fromHere = () => !!root.current && !!scope && currentEmojiPackScope(scope) && !channelBarrier(getChannel(channel.id), channel.guild_id ?? null);
  const expand = useCallback((target: "title" | "body") => {
    if (!writable || sending) return;
    focus.current = target;
    setExpanded(true);
    setStarted(true);
    onSearch("");
    if (channel.topic && !readJSON(seen, false)) setGuidelines(true);
  }, [writable, sending, channel.topic, seen, onSearch]);
  function collapse() {
    title.current?.blur();
    editor.current?.element()?.blur();
    setExpanded(false);
    setPreview(false);
    setProblem(undefined);
    setFocused(false);
  }
  function clear() {
    if (sending) return;
    if (writable) post.clear();
    onSearch("");
    setStarted(false);
    collapse();
  }
  function stageSticker(sticker?: StickerItem) {
    if (fromHere()) { post.update({ sticker }); setProblem(undefined); }
  }
  return { ...props, game, stageSticker, scope, writable, canAttach, maxMB, limit, cooldown, post, tray, sticker, sending,
    uploads, body, open, started, setStarted, focused, setFocused, preview, setPreview, guidelines, setGuidelines,
    problem, setProblem, root, title, editor, upload, focus, seen, name, resume, hasBody, hasMessage, canPreview,
    tags, applied, missingTag, valid, fromHere, expand, collapse, clear };
}

type PostForm = ReturnType<typeof usePostForm>;

function useComposerEffects(form: PostForm) {
  const { channel, name, writable, canAttach, tray, uploads, open, preview, setPreview, sending, title, focus, editor,
    resume, onSearch, root, scope, expand, maxMB, upload, setProblem, collapse } = form;
  useLayoutEffect(() => {
    if (!writable && form.started) { collapse(); form.setStarted(false); }
    if (!canAttach && uploads?.length) useComposerStore.getState().clearUploads(tray);
  }, [writable, canAttach, tray, uploads]);
  useLayoutEffect(() => {
    const el = title.current;
    if (!el || !open) return;
    const resize = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (el.parentElement) observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, [name, open, preview]);
  useLayoutEffect(() => {
    if (!open || preview || sending) return;
    if (focus.current === "body") editor.current?.focus();
    else if (focus.current === "title") title.current?.focus();
    focus.current = null;
  }, [open, preview, sending]);
  useEffect(() => {
    if (!open && writable && !resume && name !== form.search) onSearch(name);
  }, [open, writable, resume, onSearch, name, form.search]);

  const addFiles = useCallback((files: File[]) => {
    const live = getChannel(channel.id);
    if (!files.length || sending || !root.current || !scope || !currentEmojiPackScope(scope) || !canPostExpression(live) ||
      channelBarrier(live, channel.guild_id ?? null) || !can(Permissions.ATTACH_FILES, live)) return;
    if (!open) expand("title");
    setPreview(false);
    setProblem(undefined);
    useComposerStore.getState().addUploads(tray, files, maxMB);
  }, [channel.id, expand, maxMB, open, scope, sending, tray]);
  const dragging = useDragUpload(root, canAttach && !sending, addFiles);
  const pickFiles = useCallback(() => upload.current?.click(), []);
  const media = { channel, tray, disabled: sending, maxMB, addFiles, content: form.body };
  return { media, dragging, pickFiles };
}

async function submit(form: PostForm) {
  const { channel, post, fromHere, open, sending, valid, cooldown, body, sticker, uploads, setProblem, canAttach,
    limit, tray, maxMB, setPreview, name, applied, setStarted, setGuidelines, seen, collapse, focus } = form;
  if (sending || !fromHere() || !open || !valid || cooldown) return;
  const content = outgoingContent(body.trim(), channel.guild_id ?? null, { channelId: channel.id });
  if (!messageContent(content).content && !sticker && !uploads?.length) {
    setProblem({ field: "body", message: t("w/BT3G") });
    return;
  }
  if (content.length > limit) {
    if (limit === 2000 && canAttach) showLongerMessages(() => {
      if (!fromHere() || !post.current() || !can(Permissions.ATTACH_FILES, getChannel(channel.id))) return;
      if (useComposerStore.getState().addUploads(tray, [messageFile(body)], maxMB)) {
        post.update({ body: "" });
        setPreview(false);
      }
    });
    else showMessageLimit(channel, content.length, limit, false);
    return;
  }
  const job = post.begin();
  if (!job) return;
  setProblem(undefined);
  let sent = false;
  try {
    const thread = await submitPost(channel, { name: name.trim(), content, appliedTags: applied, sticker }, uploads,
      () => job.active() && fromHere());
    sent = true;
    announce(t("zDAG2N"));
    if (!fromHere() || !job.active()) return;
    setStarted(false);
    setGuidelines(false);
    collapse();
    writeJSON(seen, true);
    if (sticker) recordStickerUse(sticker.id);
    useUIState.getState().setSidePanel(channel.id, { kind: "thread", panel: { parentChannelId: channel.id, threadId: thread.id } });
  } catch (error) {
    if (!fromHere() || !job.active()) return;
    if (error instanceof ActionError) return showActionError(error);
    const failure = postProblem(error);
    focus.current = failure.field === "title" ? "title" : "body";
    setPreview(false);
    setProblem(failure);
  } finally { job.finish(sent); }
}

function PostFields({ form, addFiles, pickFiles }: { form: PostForm; addFiles(files: File[]): void; pickFiles(): void }) {
  const { post, editor, channel, body, name, hasBody, open, writable, onSearch, setStarted, problem, setProblem,
    preview, title, sending, setFocused, resume, expand, canAttach, fromHere, limit, sticker } = form;
  function changeTitle(text: string) {
    const next = cleanTitle(text);
    if (writable) post.update({ name: next });
    if (!open) onSearch(next);
    if (!next.trim() && !hasBody) setStarted(false);
    if (problem?.field !== "body") setProblem(undefined);
  }
  function titleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    const el = event.currentTarget;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (open) { if (name.trim()) editor.current?.focus(); }
      else if (event.shiftKey && writable) expand("body");
      else if (name.trim()) onSearch(name, true);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      const end = event.key === "End";
      const anchor = el.selectionDirection === "backward" ? el.selectionEnd : el.selectionStart;
      const pos = end ? name.length : 0;
      if (event.shiftKey) el.setSelectionRange(end ? anchor : 0, end ? pos : anchor, end ? "forward" : "backward");
      else el.setSelectionRange(pos, pos);
    }
  }
  return <div className={cx("postFields", preview && "postPreviewing")}>
    {preview ? <div className="postTitle heading-sm/semibold">{name}</div> : <textarea rows={1} maxLength={100} ref={title} disabled={sending}
      className="postTitle heading-lg/semibold" value={name} aria-invalid={problem?.field === "title" || undefined}
      placeholder={t(!writable ? "5h0QOP" : open || resume ? "lU4dDS" : "CjmivA")}
      aria-label={t(open || resume ? "lU4dDS" : "L9fR+P")} onChange={(e) => changeTitle(e.currentTarget.value)}
      onFocus={() => setFocused(true)} onClick={() => { if (!open && resume) expand("title"); }}
      onBlur={(e) => { setFocused(false); if (e.currentTarget.value.trim() !== name) changeTitle(e.currentTarget.value.trim()); }}
      onKeyDown={titleKey} onPaste={(e) => {
        if (!canAttach || !e.clipboardData.files.length) return;
        e.preventDefault();
        addFiles([...e.clipboardData.files]);
      }} />}
    {problem?.field === "title" && <div role="alert" className="postError">{problem.message}</div>}
    {open && <PostEditor channel={channel} editor={editor} value={body} disabled={sending} onSticker={form.stageSticker} preview={preview} limit={limit} sticker={sticker}
      addFiles={canAttach ? addFiles : undefined} pickFiles={canAttach ? pickFiles : undefined}
      onChange={(next) => {
        if (!fromHere()) return;
        post.update({ body: next });
        if (problem?.field !== "title") setProblem(undefined);
      }} />}
    {preview && <Text variant="body-sm/normal" className="postPreviewLabel">{t("WE/cYo")}</Text>}
    {problem?.field === "body" && <div role="alert" className="postError">{problem.message}</div>}
  </div>;
}

export function PostComposer(props: Props) {
  const form = usePostForm(props);
  const { channel, search, result, post, game, root, focus, editor, guidelines, setGuidelines, name, open,
    writable, focused, resume, sending, valid, cooldown, expand, collapse, clear, body, canAttach, upload,
    tray, tags, applied, setProblem, preview, setPreview, canPreview, limit, missingTag, hasMessage, problem } = form;
  const { media, dragging, pickFiles } = useComposerEffects(form);
  const { addFiles } = media;
  const loading = !!search.trim() && (result?.name !== search.trim() || result.loading);
  const guideButton = channel.topic && <Tooltip text={t("4d4T4l")}><Button variant="secondary" size="small" className="postIconButton" icon={BookCheckIcon}
    aria-label={t("4d4T4l")} aria-expanded={guidelines} onClick={() => setGuidelines(!guidelines)} /></Tooltip>;
  const action = !game && <Button rounded icon={ChatIcon} className="postSubmit" disabled={!writable || open && (!valid || !!cooldown)}
    submitting={sending} onClick={() => open ? void submit(form) : expand(name.trim() ? "body" : "title")}>
    {t(open ? "pIuQI6" : "TyAuoT")}
  </Button>;
  const showResults = !open && !!search.trim();
  const hint = !open && focused && !game;
  const previewLabel = t(preview ? "ojM1xJ" : "SKNnqq");
  return <div ref={root} className="postComposer">
    <UploadArea container={root.current?.parentElement ?? null} title={t("RBBLhL")} instructions={t("lpgkzq")} dragging={dragging} />
    <div className={cx("mainCard postForm", open && "postExpanded")} role="group" aria-label={t(writable ? "dq7mAa" : "5h0QOP")}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing || sending) return;
        if (open) collapse();
        else if (search) clear();
        else return;
        e.stopPropagation();
        e.preventDefault();
      }}>
      <div className="postTop">
        <div className="postPrefix">
          {loading && !open ? <Spinner /> : open || !resume && !!name ?
            <button type="button" aria-label={t(open ? "Eq9seb" : "78fJNN")} onClick={clear} disabled={sending}><CircleXIcon size="md" /></button>
            : resume ? <PencilIcon size="md" /> : <MagnifyingGlassIcon size="md" />}
        </div>
        <PostFields form={form} addFiles={addFiles} pickFiles={pickFiles} />
        {!open && <div className="postFormActions">{guideButton}{action}</div>}
        {open && canAttach && <PostMediaButton {...media} />}
      </div>
      {open && <>
        {canAttach && <>
          <input hidden ref={upload} type="file" multiple disabled={sending} onChange={(e) => {
            addFiles([...(e.currentTarget.files ?? [])]); e.currentTarget.value = "";
          }} />
          <UploadFeedback channelId={tray} onRetry={() => void submit(form)} disabled={sending || !valid} />
          <PostMediaStrip {...media} />
        </>}
        <ComposerTags guildId={channel.guild_id} tags={tags} selected={applied} disabled={sending} onChange={(tags) => {
          setProblem(undefined); post.update({ tags });
        }} />
        <div className="postBar">
          <PostExpressions channel={channel} value={body} editor={editor} disabled={sending || preview} onSticker={form.stageSticker} />
          <div className="postFormActions">
            {limit - body.length <= limit / 10 || limit === 4000 && body.length > 2000 ?
              <CharacterCount remaining={limit - body.length} maximum={limit} selectOverflow={preview ? undefined : () => editor.current?.selectOverflow?.()} /> : null}
            {!!channel.rate_limit_per_user && <PostSlowmode rate={channel.rate_limit_per_user} until={cooldown} />}
            {guideButton}
            {canPreview && <Tooltip text={previewLabel}><Button size="small" variant="secondary" className="postIconButton" icon={preview ? EyeSlashIcon : EyeIcon} aria-label={previewLabel}
              aria-pressed={preview} disabled={sending} onClick={() => { if (preview) focus.current = "body"; setPreview(!preview); }} /></Tooltip>}
            {action}
          </div>
        </div>
        {missingTag && !!name.trim() && hasMessage && <div className="postError" role="alert">{t("xPfNQi")}</div>}
        {problem && !problem.field && <div className="postError" role="alert">{problem.message}</div>}
      </>}
      {(showResults || hint) && <div className="postMatches body-xs/normal">
        {showResults && <span role="status">{loading ? t("/9i3qq") : result?.count ? t("tBz/8b", { numPosts: result.count, query: search }) : t("DbgHxi")}
          {!loading && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={clear}>{t("VkKicb")}</button>}
        </span>}
        {hint && <span>{writable ? <><kbd>SHIFT</kbd> + <kbd>ENTER</kbd> {t("ZvJ0yh")}</> : t("iyzwnD")}</span>}
      </div>}
    </div>
    {guidelines && channel.topic && <Guidelines channel={channel} close={() => setGuidelines(false)} />}
  </div>;
}
