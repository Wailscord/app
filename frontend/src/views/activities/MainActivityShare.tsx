import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Checkbox, Modal, SearchBar, Spinner, Text, TextArea } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import type { MainActivityApplication, MainActivityPrompt } from "@/discord/mainActivity";
import { ChannelType } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import type { MainActivityLaunch } from "@/stores/actions/mainActivity";
import { clipboardPNG } from "@/utils/clipboardPNG";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useRecipients, type InviteRecipient } from "./activityInvite";
import { ActivityContentPreview, type ContentPrompt } from "./ActivityContentPreview";

interface Props {
  app: Pick<MainActivityApplication, "id" | "name">;
  launch: Pick<MainActivityLaunch, "accountId" | "destination">;
  send(row: InviteRecipient, check: () => void, note: string): Promise<void>;
  prompt: ContentPrompt | Extract<MainActivityPrompt, { type: "shareLink" }> |
    (Extract<MainActivityPrompt, { type: "shareMoment" }> & { preview(signal: AbortSignal): Promise<string> });
  check(): void;
  onClose(copied: boolean): void;
}

export function MainActivityShare(props: Props) {
  const open = useModalOpen();
  const [blocked] = useState(open || document.hidden);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const { onClose } = props;
  useLayoutEffect(() => {
    if (blocked || privateMode) onClose(false);
  }, [blocked, privateMode, onClose]);
  return blocked || privateMode ? null : <SharePicker {...props} />;
}

function useMomentPreview(prompt: Props["prompt"], current: () => void) {
  const moment = prompt.type === "shareMoment";
  const [preview, setPreview] = useState<string>();
  const [ready, setReady] = useState(!moment);
  const [failed, setFailed] = useState(false);
  const load = useEffectEvent(async (signal: AbortSignal) => {
    if (prompt.type !== "shareMoment" || signal.aborted) return;
    try {
      current();
      const source = await prompt.preview(signal);
      signal.throwIfAborted();
      current();
      if (!/^data:image\/(?:png|jpeg|gif|webp);base64,/.test(source)) throw new Error("Invalid image preview");
      setPreview(source);
    } catch { if (!signal.aborted) setFailed(true); }
  });
  useEffect(() => {
    if (!moment) return;
    const request = new AbortController();
    queueMicrotask(() => void load(request.signal));
    return () => request.abort();
  }, [moment, prompt.requestId]);
  return { preview, failed, ready, setReady, setFailed };
}

function ActivityLinkPreview({ prompt, launch }: { prompt: Extract<MainActivityPrompt, { type: "shareLink" }>; launch: Props["launch"] }) {
  return <>
    <Text className="activitySharePreview scroller-thin" variant="body-sm/normal" dir="auto">{prompt.message}</Text>
    {!prompt.message.includes(prompt.url) && <Text variant="body-sm/normal" className="mainActivityLink">{t("WqhZss")}: {prompt.url}</Text>}
    <Text className="activityShareNotice" variant="body-sm/normal" color="text-subtle">
      {launch.destination?.appChannel ? "The link includes your user ID and the app channel ID." : "The link includes your user ID."}
    </Text>
  </>;
}

function SharePicker({ send: deliver, app, launch, prompt, onClose, check }: Props) {
  const moment = prompt.type === "shareMoment";
  const forward = prompt.type === "shareContent";
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(forward && !!prompt.content.attachments?.length);
  const maxNote = forward ? prompt.content.limit - prompt.message.length - 1 : 0;
  const image = useRef<HTMLImageElement>(null);
  const [selected, select] = useState<InviteRecipient[]>([]);
  const [busy, setBusy] = useState<"copy" | "send">();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [confirmed, setConfirmed] = useState<number>();
  function current() {
    check();
    if (hidePersonalInformation(useStreamerMode.getState())) throw new Error("Activity sharing is hidden.");
  }
  const { preview, failed, ready, setReady, setFailed } = useMomentPreview(prompt, current);
  useEffect(() => {
    if (!moment || !copied) return;
    const id = setTimeout(() => setCopied(false), 1000);
    return () => clearTimeout(id);
  }, [moment, copied]);
  function close() { onClose(!moment && copied); }
  async function copy() {
    if (busy || !ready) return;
    setBusy("copy");
    try {
      current();
      if (!moment) await navigator.clipboard.writeText(prompt.url);
      else {
        if (!image.current) return;
        await navigator.clipboard.write([new ClipboardItem({ "image/png": clipboardPNG(image.current, current) })]);
      }
      setCopied(true);
      setCopyError(false);
    } catch { setCopyError(true); }
    finally { setBusy(undefined); }
  }
  async function send() {
    if (!ready || busy || loading || !selected.length || confirmed != null) return;
    setBusy("send");
    let sent = 0;
    try {
      for (const row of selected) {
        await deliver(row, current, note.trim() ? note : "");
        sent++;
      }
      current();
      if (moment) showToast(t("jQULqL", { applicationName: app.name }), { kind: "success" });
      if (forward) showToast(t("kwmYkt"), { kind: "success" });
      close();
    } catch {
      setConfirmed(sent);
      setBusy(undefined);
    }
  }
  const canCopy = !moment || typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write && typeof OffscreenCanvas !== "undefined";
  return <Modal title={t(forward ? "+SkRRj" : "r9qKow")} className={forward ? "activityForward" : undefined}
    subtitle={<><bdi>{app.name}</bdi> · {t("qSHshq")}: {app.id}</>}
    onClose={close} dismissable={moment || !busy} footer={<>
      {canCopy && !failed && <Button variant="secondary" disabled={!ready || !!busy || moment && copied} submitting={busy === "copy"}
        onClick={() => void copy()}>{t(copied ? "t5VZ88" : moment ? "tvUqWn" : "WqhZss")}</Button>}
      {confirmed == null && !failed ? <Button disabled={!ready || loading || !selected.length || !!busy} submitting={busy === "send"}
        onClick={() => void send()}>{t("TXNS7S")}</Button> : <Button onClick={close}>{t("XYt3Al")}</Button>}
    </>}>
    {forward ? <ActivityContentPreview prompt={prompt} name={app.name} check={current} busy={!!busy}
      setLoading={setLoading} fail={() => setFailed(true)} /> : moment ? <>
      {failed ? <Text role="alert" color="text-feedback-critical">Could not load this image. Nothing was sent.</Text> :
        preview ? <img className="activityMomentPreview" ref={image} alt={t("SJNNgO")} src={preview}
          onLoad={() => setReady(true)} onError={() => setFailed(true)} /> : <Spinner />}
      {!failed && <Text variant="body-sm/normal" className="activityShareNotice" dir="auto">{t("jQULqL", { applicationName: app.name })}</Text>}
    </> : <ActivityLinkPreview prompt={prompt} launch={launch} />}
    {copyError && <Text role="alert" color="text-feedback-critical">{moment ? t("PTPbjx") : "Could not copy the link."}</Text>}
    {confirmed != null ? <Text role="alert" color="text-feedback-critical">Confirmed {confirmed} of {selected.length} messages. Check your chats before trying again.</Text> :
      ready && !failed && <ShareDestinations account={launch.accountId} application={app.id} selected={selected} select={select}
        busy={!!busy} moment={moment} attach={moment || forward && !!prompt.content.attachments?.length} />}
    {forward && maxNote > 0 && !failed && confirmed == null && <TextArea rows={2} label={t("ZV02cV")} value={note}
      maxLength={maxNote} onChange={setNote} disabled={!!busy} showCharacterCount />}
  </Modal>;
}

function destinationName(row: InviteRecipient) {
  return row.channel?.type === ChannelType.GUILD_VOICE ? `Voice chat: ${row.label}` : row.label;
}

export function ShareDestinations({ account, application, selected, select, busy, moment, attach, blocked }: {
  account: string; application: string; selected: InviteRecipient[]; select(rows: InviteRecipient[]): void; busy: boolean; moment: boolean; attach: boolean;
  blocked?(row: InviteRecipient): string | undefined;
}) {
  const maxShares = moment ? 10 : 5;
  const [query, search] = useState("");
  const [limit, setLimit] = useState(40);
  const rows = useRecipients(account, application, query, limit, attach ? "moment" : "link");
  const available = rows.filter((row) => !selected.some((picked) => picked.key === row.key));
  return <>
    <SearchBar query={query} onChange={(value) => { search(value); setLimit(40); }} placeholder={t("5h0QOP")} aria-label={t("5h0QOP")} autoFocus />
    {!!selected.length && <div className="activitySharePicked">
      <Text variant="body-sm/medium" color="text-subtle">{selected.length >= maxShares && moment ? t("mdE9iE", { maxShares }) :
        `Send to (${selected.length}/${maxShares})`}</Text>
      {selected.map((row) => <Checkbox key={row.key} checked disabled={busy || !!blocked?.(row)} onChange={() => select(selected.filter((r) => r !== row))}>
        <bdi>{destinationName(row)}</bdi>{row.detail && <> · <bdi>{row.detail}</bdi></>}
      </Checkbox>)}
    </div>}
    <div className="activityInviteList activityShareList scroller-thin" onScroll={({ currentTarget: list }) => {
      if (rows.length === limit && list.scrollHeight - list.scrollTop - list.clientHeight < 120) setLimit(limit + 40);
    }}>
      {!available.length && <Text color="text-subtle">{t("V6nAfF")}</Text>}
      {available.map((row) => {
        const reason = blocked?.(row);
        return <Checkbox key={row.key} checked={false} description={reason ?? row.detail} disabled={busy || !!reason || selected.length >= maxShares}
          onChange={() => { select([...selected, row]); search(""); setLimit(40); }}><bdi>{destinationName(row)}</bdi></Checkbox>;
      })}
    </div>
  </>;
}
