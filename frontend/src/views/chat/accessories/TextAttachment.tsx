import { Component, lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchSorter } from "match-sorter";
import { Button, ContextMenu, Modal, Popout, Spinner, TextInput, Tooltip, type MenuEntry } from "@/components/common";
import { useRestoreFocus } from "@/components/common/layer/Layer";
import type { Attachment } from "@/discord/types";
import type { AttachmentContext, IconButtonProps } from "@/extensions/api";
import { Slot } from "@/extensions/Slot";
import { t } from "@/i18n";
import { AngleBracketsIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, DownloadIcon, MaximizeIcon, MoreHorizontalIcon } from "@/icons";
import { Code, languages } from "@/markdown/Code";
import { proxied } from "@/platform/native";
import { formatFileSize } from "@/utils/filesize";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { saveAttachment, useAttachment } from "./AttachmentActions";
import { previewExcerpt, previewLines, readPreview, type TextPreview } from "./textPreview";
import "./textAttachment.css";

const Markdown = lazy(() => import("./PreviewMarkdown"));
const markdownLanguages = new Set(["markdown", "md", "mkd", "mkdown"]);

function LanguagePicker({ language, choose }: { language: string; choose(value: string): void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<number>();
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useRestoreFocus();
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const filtered = useMemo(() => query ? matchSorter(languages, query) : languages, [query]);
  const index = focus ?? filtered.indexOf(language);
  useLayoutEffect(() => {
    if (!list.current) return;
    if (index < 0) list.current.scrollTop = 0;
    else list.current.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, query]);
  return <div className="fileLanguagePicker">
    <TextInput inputRef={input} size="sm" role="combobox" aria-expanded aria-controls={id} aria-label={t("utm4qs")}
      aria-autocomplete="list" aria-activedescendant={filtered[index] && `${id}-${index}`} placeholder={t("GofftW")} value={query}
      onChange={(text) => { setQuery(text); setFocus(undefined); }} onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        const last = filtered.length - 1;
        switch (e.key) {
          case "Enter": if (filtered[index]) choose(filtered[index]); break;
          case "Home": setFocus(0); break;
          case "End": setFocus(last); break;
          case "PageDown":
          case "ArrowDown": setFocus(index < 0 ? 0 : Math.min(last, index + (e.key === "PageDown" ? 10 : 1))); break;
          case "PageUp":
          case "ArrowUp": setFocus(Math.max(0, index - (e.key === "PageUp" ? 10 : 1))); break;
          default: return;
        }
        e.stopPropagation();
        e.preventDefault();
      }} />
    <div id={id} role="listbox" aria-label={t("utm4qs")} ref={list} className="scroller-base scroller-thin">
      {filtered.map((lang, i) => <div key={lang} id={`${id}-${i}`} role="option" aria-selected={lang === language}
        data-active={index === i || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(lang)}>{lang}</div>)}
      {!filtered.length && <span role="status">{t("fAW3z4")}</span>}
    </div>
  </div>;
}

interface Display {
  language: string;
  wrap: boolean;
  markdown: boolean;
}

interface FileProps {
  attachment: Attachment;
  target?: AttachmentContext;
  file: TextPreview;
  initial: Display;
}

interface FooterProps {
  file: TextPreview;
  attachment: Attachment;
  target?: AttachmentContext;
  display: Display;
  change(next: Display): void;
  maximize?(): void;
  children?: ReactNode;
}

function Footer({ file, attachment, target, display, change, maximize, children }: FooterProps) {
  const link = useRef<HTMLAnchorElement>(null);
  const { language, wrap, markdown } = display;
  const size = formatFileSize(attachment.size);
  const actions: MenuEntry[] = [
    { type: "item", id: "download", icon: DownloadIcon, label: t("1WjMbC"), action: () => {
      if (target) void saveAttachment(target);
      else link.current?.click();
    } },
    { type: "checkbox", id: "word-wrap", label: t("AMKNT1"), checked: wrap, action: () => change({ ...display, wrap: !wrap }) },
  ];
  if (markdownLanguages.has(language)) actions.push({
    type: "checkbox", id: "render-markdown", label: t("zstmkn"), checked: markdown,
    action: () => change({ ...display, markdown: !markdown }),
  });
  return <div className="textFileFooter" role="group" aria-label={t("TlXA8e")}>
    {children}
    <div className="textFileName">
      <Tooltip text={`${attachment.filename} (${size})`}><div className="body-sm/normal">{attachment.filename}</div></Tooltip>
      <span className="body-xs/normal">{size}</span>
    </div>
    {target && <Slot name="attachment.text" props={{ ...target, text: file.text, complete: !file.bytesLeft }} />}
    <Popout position="left" align={maximize ? "top" : "bottom"} renderPopout={({ closePopout }) =>
      <LanguagePicker language={language} choose={(value) => { change({ ...display, language: value }); closePopout(); }} />}>
      <button type="button" className="fileTool wc-focus-ring" aria-label={t("utm4qs")} aria-haspopup="listbox" title={t("utm4qs")}><AngleBracketsIcon size="sm" /></button>
    </Popout>
    {maximize && <Tooltip text={t("0PQYk3")}><button type="button" className="fileTool wc-focus-ring" aria-label={t("0PQYk3")} onClick={maximize}><MaximizeIcon size="sm" /></button></Tooltip>}
    <Popout position="top" align="left" renderPopout={({ closePopout }) =>
      <ContextMenu inline items={actions} onClose={closePopout} aria-label={t("PdRCRg")} />}>
      <button type="button" className="fileTool wc-focus-ring" aria-label={t("UKOtz+")} aria-haspopup="menu" title={t("UKOtz+")}><MoreHorizontalIcon size="sm" /></button>
    </Popout>
    {!target && <a ref={link} hidden href={proxied(attachment.url)} download={attachment.filename} />}
  </div>;
}

export function FileButton({ label, pressed, disabled, onClick, onContextMenu, children }: IconButtonProps) {
  return <Tooltip text={label}><button type="button" className="fileTool wc-focus-ring" aria-label={label} aria-pressed={pressed} disabled={disabled}
    onClick={onClick} onContextMenu={onContextMenu}>{children}</button></Tooltip>;
}

class PreviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function Viewer({ attachment, target, file, initial, close }: FileProps & { close?(): void }) {
  const [display, change] = useState(initial);
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => previewLines(file.text), [file.text]);
  const { text, notice } = previewExcerpt(file, lines, close ? "full" : expanded ? "expanded" : "collapsed");
  const { language, wrap, markdown } = display;
  const renderMarkdown = markdown && markdownLanguages.has(language);
  const toggle = `${t(expanded ? "iTcuma" : "dcl9MQ")} (${t(file.bytesLeft ? "yJcYan" : "Go5Vvs", { lines: lines.count })})`;
  useEffect(() => {
    if (!close) return;
    function selectAll(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key !== "a" || event.defaultPrevented || !body.current) return;
      const dialog = body.current.closest('[role="dialog"]');
      const active = document.activeElement;
      if (!active || !dialog?.contains(active) || active.closest("input,textarea,[contenteditable=true]")) return;
      const selection = document.getSelection();
      if (!selection) return;
      event.preventDefault();
      selection.selectAllChildren(body.current);
    }
    document.addEventListener("keydown", selectAll);
    return () => document.removeEventListener("keydown", selectAll);
  }, [close]);
  const plain = <pre><code>{text}{notice}</code></pre>;
  const content = <div ref={body} className="textFileBody scroller-base scroller-thin" data-wrap={wrap || undefined}
    data-collapsed={!close && !expanded && !renderMarkdown || undefined}>
    <PreviewBoundary key={`${language}:${renderMarkdown}`} fallback={plain}>
      {renderMarkdown ? <Suspense fallback={plain}><Markdown text={text} notice={notice.trim()} /></Suspense>
        : <pre><Code className="textFileCode" language={language} text={text + notice} /></pre>}
    </PreviewBoundary>
  </div>;
  const footer = <Footer file={file} attachment={attachment} target={target} display={display} change={change} maximize={close ? undefined : () => setFull(true)}>
    {!close && lines.count > 6 && <Tooltip text={toggle}><Button size="small" variant="secondary" aria-label={toggle} aria-expanded={expanded}
      icon={expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon} onClick={() => setExpanded(!expanded)} /></Tooltip>}
  </Footer>;
  if (close) return <Modal aria-label={t("qxQjc+")} className="textFileDialog" size="xxl" onClose={close} footer={footer}>{content}</Modal>;
  return <>{content}{footer}{full && <Viewer attachment={attachment} target={target} file={file} initial={display} close={() => setFull(false)} />}</>;
}

type AttachmentProps = { attachment: Attachment; children: ReactNode };

function TextContent({ attachment, children, target, onContextMenu }: AttachmentProps & ReturnType<typeof useAttachment>) {
  const [preview, setPreview] = useState<TextPreview | null>();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const { url, content_type, size, filename } = attachment;
  useEffect(() => {
    const controller = new AbortController();
    const receive = (next: TextPreview | null) => { if (!controller.signal.aborted) setPreview(next); };
    void readPreview({ url, content_type, size }, controller.signal).then(receive, () => receive(null));
    return () => controller.abort();
  }, [url, content_type, size]);
  const file = useMemo(() => preview && hideInvites ? { ...preview, text: redactInvites(preview.text) } : preview, [preview, hideInvites]);
  if (file === null) return children;
  return <div className="textFile" onContextMenu={onContextMenu}>
    {file ? <Viewer attachment={attachment} target={target} file={file}
      initial={{ language: filename.slice(filename.lastIndexOf(".") + 1), wrap: true, markdown: true }} /> : <Spinner />}
  </div>;
}

export function TextAttachment({ attachment, children }: AttachmentProps) {
  const access = useAttachment(attachment);
  if (access.hidden) return children;
  const { id, filename, size, content_type } = attachment;
  return <TextContent key={`${id}:${size}:${content_type}:${filename}`} attachment={attachment} {...access}>{children}</TextContent>;
}
