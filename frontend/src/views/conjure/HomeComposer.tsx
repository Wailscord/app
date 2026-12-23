import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ContextMenu, MenuItem, Modal, Popout, Text, Tooltip } from "@/components/common";
import { Button } from "@/components/common/Button";
import { t, type MessageKey } from "@/i18n";
import { ArrowLargeUpIcon, BrowserPlusIcon, FileUpIcon, FiltersHorizontalIcon, ImagesIcon, MusicIcon, PlusLargeIcon } from "@/icons";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { canCreateProject, openDiscordProject, openProjectImport, usePromptFocus } from "./projects";

const examples = ["qbaf5O", "i0y7Ld", "vYjIS6", "gtX7tS", "H8fuGK", "tZv5cM", "Y/453A", "7Bmvti", "Nj8nah", "a7XuBF", "tqEROk"] as const;

function PromptExample({ focused, reduced }: { focused: boolean; reduced: boolean }) {
  const [active, setActive] = useState(() => document.hasFocus());
  const [index, setIndex] = useState(0);
  const [length, setLength] = useState(0);
  const text = t(examples[index]);
  useEffect(() => {
    const focus = () => setActive(true);
    const blur = () => setActive(false);
    window.addEventListener("focus", focus);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", blur);
    };
  }, []);
  useEffect(() => {
    if (!active || focused) return;
    const next = () => setIndex(i => (i + 1) % examples.length);
    if (reduced) {
      const timer = window.setTimeout(next, 4000);
      return () => window.clearTimeout(timer);
    }
    let timer: number;
    let frame: number;
    const animate = (deleting: boolean) => {
      const start = performance.now();
      const tick = (now: number) => {
        const changed = Math.max(0, Math.floor((now - start) / (deleting ? 4 : 14)));
        const count = Math.min(changed, text.length);
        setLength(deleting ? text.length - count : count);
        if (count < text.length) frame = requestAnimationFrame(tick);
        else timer = window.setTimeout(deleting ? next : () => animate(true), deleting ? 250 : 2800);
      };
      frame = requestAnimationFrame(tick);
    };
    animate(false);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [active, focused, reduced, text]);
  return <span aria-hidden="true" className="cjHomeExample">{reduced || focused || !active ? text : text.slice(0, length)}</span>;
}

const files = [
  ["add-images-videos", "51+9lc", ImagesIcon],
  ["add-sounds", "10ljr2", MusicIcon],
  ["add-other-files", "aotDee", FileUpIcon],
] as const;

type Action = typeof files[number][1] | "3E7Yc0" | "CONJURE_COPY_OPEN";
export interface PromptWriter {
  fill: (idea: string) => void;
  drop: () => void;
}

interface ComposerProps {
  guildId?: string;
  account: string;
  reduced: boolean;
  placeholder?: string;
  ref: Ref<PromptWriter>;
}

export function HomeComposer({ account, guildId, reduced, placeholder, ref }: ComposerProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const session = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  usePromptFocus(input);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const [idea, setIdea] = useState("");
  const [focused, setFocused] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const empty = !idea.trim();
  useImperativeHandle(ref, () => ({
    fill(text) {
      setIdea(text);
      input.current?.focus({ preventScroll: true });
    },
    drop() { request("aotDee"); },
  }));
  useLayoutEffect(() => {
    const box = input.current;
    if (box == null) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
    if (document.activeElement === box && box.selectionStart === box.value.length) box.scrollTop = box.scrollHeight;
  }, [idea]);

  function allowed() {
    const mode = useStreamerMode.getState();
    const user = useUserStore.getState();
    return input.current != null && user.currentUserId === account && canCreateProject(guildId)
      && user.authSession === session && useLurkingStore.getState().generation === generation
      && !hidePersonalInformation(mode) && hideInstantInvites(mode) === hideInvites;
  }
  function request(next: Action) {
    if (action == null && allowed()) setAction(next);
  }
  return <div className="cjHomeNarrow cjHomeComposer">
    <div className="cjHomeBox">
      <div className="cjHomeInput body-md/normal">
        <textarea className="scroller-thin" rows={3} ref={input} value={idea} aria-label={t("cwrS1O")} autoComplete="off" spellCheck={false}
          placeholder={placeholder} autoFocus={!!placeholder}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChange={event => setIdea(hideInvites ? redactInvites(event.currentTarget.value) : event.currentTarget.value)}
          onPaste={event => {
            if (!event.clipboardData.types.includes("Files")) return;
            event.preventDefault();
            request("aotDee");
          }}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!empty) request("CONJURE_COPY_OPEN");
          }} />
        {!idea && !placeholder && <PromptExample focused={focused} reduced={reduced} />}
      </div>
      <div className="cjHomeTools">
        <Popout position="top" align="left" animation="none" renderPopout={({ closePopout }) => (
          <ContextMenu inline onClose={closePopout} aria-label={t("d56gCa")}>
            {files.map(([id, label, icon]) => <MenuItem key={id} id={id} label={t(label)} icon={icon} action={() => request(label)} />)}
            <MenuItem id="import-project" label={t("p/k5i7")} icon={BrowserPlusIcon} action={() => { if (allowed()) openProjectImport(guildId); }} />
          </ContextMenu>
        )}>
          <button type="button" className="cjHomeTool" aria-haspopup="menu" aria-label={t("d56gCa")}><PlusLargeIcon size="refresh_sm" /></button>
        </Popout>
        <Tooltip text={t("3E7Yc0")}>
          <button type="button" className="cjHomeTool cjHomeSettings" aria-haspopup="dialog" aria-label={t("3E7Yc0")} onClick={() => request("3E7Yc0")}><FiltersHorizontalIcon size="refresh_sm" /></button>
        </Tooltip>
        <Tooltip text={t("CONJURE_COPY_OPEN")}>
          <button type="button" className="cjHomeTool cjHomeSubmit" aria-haspopup="dialog" aria-label={t("CONJURE_COPY_OPEN")} disabled={empty} onClick={() => request("CONJURE_COPY_OPEN")}><ArrowLargeUpIcon size="refresh_sm" /></button>
        </Tooltip>
      </div>
    </div>
    {guildId && <Text variant="footnote/normal" color="text-muted" className="cjHomeInset">{t("hebdhA")}</Text>}
    {action && <Handoff action={action} idea={idea} guildId={guildId} allowed={allowed} close={() => setAction(null)} />}
  </div>;
}

interface HandoffProps {
  action: Action;
  guildId?: string;
  idea: string;
  allowed: () => boolean;
  close: () => void;
  showPrompt?: boolean;
  onOpened?: () => void;
}

export function Handoff({ action, idea, guildId, allowed, close, showPrompt, onOpened = close }: HandoffProps) {
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const copying = action === "CONJURE_COPY_OPEN";
  async function confirm() {
    if (!allowed() || busy || (copying && !idea.trim())) return;
    setBusy(true);
    setError(null);
    try {
      if (copying) {
        try {
          if (!navigator.clipboard?.writeText) {
            setError("CONJURE_COPY_FAILED");
            return;
          }
          await navigator.clipboard.writeText(idea.trim());
        } catch {
          setError("CONJURE_COPY_FAILED");
          return;
        }
        if (!allowed()) return;
      }
      await openDiscordProject(undefined, guildId);
      if (allowed()) onOpened();
    } catch {
      setError(copying ? "CONJURE_COPIED_OPEN_FAILED" : "CONJURE_OPEN_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return <Modal title={t(action)} size="small" onClose={close} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("4gTnU0")}</Button>
      <Button submitting={busy} disabled={busy} onClick={() => void confirm()}>{copying ? t("CONJURE_COPY_OPEN") : t("8L5bZG")}</Button>
    </>}>
      <Text>{copying ? t("CONJURE_PASTE_PROMPT") : action === "3E7Yc0" ? t("CONJURE_HOSTED_MODEL") : t("CONJURE_HOSTED_FILE")}</Text>
      {showPrompt && <details className="cjHandoffReview"><summary>{t("CONJURE_CARD_PREVIEW")}</summary><Text variant="body-sm/normal">{idea}</Text></details>}
      {error && <Text role="alert" color="text-feedback-critical">{t(error)}</Text>}
    </Modal>;
}
