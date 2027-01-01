import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Checkbox, ContextMenu, Modal, openContextMenu, Popout, Select, Text, TextArea, TextInput, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { CalendarPlusIcon, PencilIcon, PlusSmallIcon, ReactionIcon, TrashIcon } from "@/icons";
import { t } from "@/i18n";
import {
  getCurrentUserId, getDraft, isPrivateChannel, setDraft, useCan, useChannel,
  useDraftStore, useSelectedChannelId,
} from "@/stores";
import { createPoll } from "@/stores/actions/creation";
import { ActionError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { guildVerification } from "@/stores/guildVerification";
import { threadCreationRights, threadDraft } from "@/views/threads/browser";
import { channelPath, getRoute, navigate } from "@/router";
import { useUIState, type ThreadOrigin } from "@/views/uiState";
import { Permissions } from "@/utils";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker, type PickedEmoji } from "@/views/expression";
import { openAlert, showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { giftPanel, giftRecipient, useGiftEnabled } from "@/views/billing/gifting/target";
import type { GiftPanel } from "@/views/billing/gifting/giftSale";
import { appendGift, giftLink } from "./gift";
import { explainScheduleFailure } from "./scheduleErrors";
import { openSchedule, scheduledToast } from "./Schedule";
import "./creation.css";

interface CreationModalProps {
  title: string;
  action: string;
  valid: boolean;
  check?: () => boolean;
  children: ReactNode;
  footer?(busy: boolean): ReactNode;
  footerInput?(busy: boolean): ReactNode;
  onClosing?: () => false | void;
  onClose(): void;
  onSubmit(): Promise<void>;
}

function CreationModal({ title, action, valid, check, children, footer, footerInput, onClosing, onClose, onSubmit }: CreationModalProps) {
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    if (!valid || busy || check?.() === false) return;
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit();
      onClose();
    } catch (reason) {
      if (reason instanceof ActionError) showActionError(reason);
      else setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={title}
      onClosing={onClosing}
      onClose={onClose}
      dismissable={!busy}
      footerInput={footerInput?.(busy)}
      footer={<>
        {footer?.(busy) ?? <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>}
        <Button type="submit" form={formId} disabled={!valid || busy} submitting={busy}>{action}</Button>
      </>}
    >
      <form
        id={formId}
        className="composerCreationForm"
        inert={busy}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        {error != null && <Text role="alert" color="text-feedback-critical">{error}</Text>}
        {children}
      </form>
    </Modal>
  );
}

interface CreationProps {
  channel: Channel;
  onClose(): void;
}

interface Answer {
  id: number;
  text: string;
  emoji?: PickedEmoji;
}

type PollErrors = Record<number, string | undefined> & { question?: string };

function pollErrors(question: string, answers: Answer[]): PollErrors {
  const errors: PollErrors = {};
  if (!question.trim()) errors.question = t("gPX3oI");
  if (!answers.some(({ text }) => text.trim())) errors[answers[0].id] = t("fYvzEX");
  for (const { id, text, emoji } of answers) if (emoji && !text.trim()) errors[id] = t("8Qqkc+");
  return errors;
}

function PollDialog({ channel, onClose }: CreationProps) {
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([{ id: 0, text: "" }, { id: 1, text: "" }]);
  const [duration, setDuration] = useState("24");
  const [allowMultiSelect, setAllowMultiSelect] = useState(false);
  const [timestamp, setTimestamp] = useState<string>();
  const blocked = useAccess(() => !!guildVerification(channel.guild_id));
  const canSchedule = useCan(Permissions.SEND_MESSAGES, channel);
  const label = timestamp ? t("ZN3tIx", { timestamp: Date.parse(timestamp) }) : t("rlf0tb");
  const pickTime = () => openSchedule({
    value: timestamp, onSubmit: setTimestamp, onClear: timestamp ? () => setTimestamp(undefined) : undefined,
  });
  const [errors, setErrors] = useState<PollErrors>({});
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const answerRefs = useRef<(HTMLInputElement | null)[]>([]);
  const checked = Object.keys(errors).length > 0 ? pollErrors(question, answers) : errors;
  const clean = !question && answers.every(({ text, emoji }) => !text && !emoji);
  function check() {
    const found = pollErrors(question, answers);
    setErrors(found);
    if (found.question) questionRef.current?.focus();
    else answerRefs.current[answers.findIndex(({ id }) => found[id])]?.focus();
    return Object.keys(found).length === 0;
  }
  function closing() {
    if (clean) return;
    openAlert({ title: t("HMrgcp"), body: t("Wxa/j8"), confirmText: t("TzJA4g"), cancelText: t("2BR5R2"), variant: "danger", onConfirm: onClose });
    return false as const;
  }
  const durations = [
    ...[1, 4, 8, 24].map((num) => ({ value: String(num), label: t("b/mgtw", { num }) })),
    { value: "72", label: t("Xn5rX3") }, { value: "168", label: t("Lmq+rj") }, { value: "336", label: t("mb8A/O") },
  ];
  return (
    <CreationModal
      title={t("GD/8X8")}
      action={t("JOj8Zk")}
      valid={!blocked}
      check={check}
      onClosing={closing}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await createPoll(channel.id, { question, answers, duration: Number(duration), allowMultiSelect }, timestamp);
        } catch (error) {
          if (timestamp) explainScheduleFailure(error);
          throw error;
        }
        if (timestamp) scheduledToast(timestamp);
      }}
      footerInput={(busy) => <Checkbox disabled={busy} checked={allowMultiSelect} onChange={setAllowMultiSelect}>{t("Ux+iQU")}</Checkbox>}
      footer={(busy) => <>
        {(timestamp || canSchedule || isPrivateChannel(channel)) && <Tooltip text={label}>
          <Button variant={timestamp ? "success" : "secondary"} icon={CalendarPlusIcon} aria-label={label} disabled={busy} onClick={pickTime} />
        </Tooltip>}
      </>}
    >
      <TextArea label={t("WBiKnI")} placeholder={t("/uQqJW")} value={question} onChange={setQuestion} textAreaRef={questionRef} error={checked.question} maxLength={300} rows={1} autosize autoFocus showCharacterCount />
      <PollAnswers channel={channel} answers={answers} setAnswers={setAnswers} errors={checked} inputs={answerRefs} />
      <div className="composerPollField">
        <Text variant="body-md/medium" color="text-strong">{t("bGHzxb")}</Text>
        <Select aria-label={t("nXNHNJ", { duration: durations.find(({ value }) => value === duration)?.label ?? "" })} value={duration} onChange={setDuration} options={durations} />
      </div>
    </CreationModal>
  );
}

function AnswerEmoji({ channel, emoji, answerNumber, picking, setPicking, onChange }: {
  channel: Channel; emoji?: PickedEmoji; answerNumber: number; picking: boolean; setPicking(open: boolean): void; onChange(emoji?: PickedEmoji): void;
}) {
  const button = !emoji ? <Button size="small" variant="icon-only" icon={ReactionIcon} aria-label={t("emdpNo", { answerNumber })} />
    : <button type="button" className="button icon-only textInputIconButton composerPollEmoji" aria-haspopup="menu" aria-label={t("ncOAha", { emojiName: emoji.name ?? "", answerNumber })}
      onClick={(event) => {
        event.stopPropagation();
        openContextMenu(event, (close) => <ContextMenu aria-label={t("cV+h7B")} onClose={close} items={[
          { type: "item", id: "poll-media-replace", label: t("CZeRhU"), action: () => setPicking(true) },
          { type: "item", id: "poll-media-delete", label: t("IhMxgu"), color: "danger", action: () => onChange() },
        ]} />);
      }}><AccessoryEmoji emoji={emoji} /><PencilIcon size="custom" width={16} height={16} aria-hidden /></button>;
  return <Popout animation="none" spacing={2} shouldShow={picking} onRequestOpen={() => { if (!emoji) setPicking(true); }} onRequestClose={() => setPicking(false)}
    renderPopout={({ closePopout }) => <EmojiPicker guildId={channel.guild_id} channelId={channel.id} onSelect={onChange} onClose={closePopout} />}>
    {button}
  </Popout>;
}

interface PollAnswersProps {
  channel: Channel;
  answers: Answer[];
  setAnswers(answers: Answer[]): void;
  errors: PollErrors;
  inputs: RefObject<(HTMLInputElement | null)[]>;
}

function PollAnswers({ channel, answers, setAnswers, errors, inputs }: PollAnswersProps) {
  const nextId = useRef(2);
  const [picking, setPicking] = useState<number>();
  const add = useRef<HTMLButtonElement>(null);
  const removals = useRef<(HTMLButtonElement | null)[]>([]);
  const addAnswer = () => {
    if (answers.length < 10) setAnswers([...answers, { id: nextId.current++, text: "" }]);
  };
  const update = (index: number, patch: Partial<Answer>) => setAnswers(answers.with(index, { ...answers[index], ...patch }));
  return (
      <div className="composerPollField" role="group" aria-label={t("oMBfeS")}>
        <Text variant="body-md/medium" color="text-strong">{t("oMBfeS")}</Text>
        {answers.map(({ id, text, emoji }, index) => {
          const number = { answerNumber: index + 1 };
          return (
            <TextInput
              key={id}
              inputRef={(input) => { inputs.current[index] = input; }}
              autoFocus={id >= 2}
              aria-label={t("3+V8G9", number)}
              placeholder={t("NNHVlv")}
              maxLength={55}
              value={text}
              error={errors[id]}
              onChange={(value) => update(index, { text: value })}
              onKeyDown={(event) => {
                if (event.key.toLowerCase() === "e" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
                  event.preventDefault();
                  event.stopPropagation();
                  return setPicking(picking === id ? undefined : id);
                }
                if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (index + 1 < answers.length) inputs.current[index + 1]?.focus();
                else addAnswer();
              }}
              prefix={<AnswerEmoji channel={channel} emoji={emoji} answerNumber={index + 1} picking={picking === id}
                setPicking={(open) => setPicking(open ? id : undefined)} onChange={(value) => {
                update(index, { emoji: value });
                inputs.current[index]?.focus();
              }} />}
              trailing={answers.length > 1 && <Button ref={(button) => { removals.current[index] = button; }} size="small" variant="icon-only" icon={TrashIcon}
                aria-label={t("22fjEc", number)} onClick={() => {
                  if (answers.length === 2) add.current?.focus();
                  else removals.current[index === answers.length - 1 ? index - 1 : index + 1]?.focus();
                  setAnswers(answers.toSpliced(index, 1));
                }} />}
            />
          );
        })}
        {answers.length < 10 && <Button ref={add} className="composerPollAdd" variant="secondary" icon={PlusSmallIcon} onClick={addAnswer}>{t("B2Uvme")}</Button>}
      </div>
  );
}

export function openCreateThread(channel: Channel, origin?: ThreadOrigin) {
  const account = getCurrentUserId();
  if (!account || !threadCreationRights(channel, origin != null && "messageId" in origin)) return;
  const route = getRoute();
  if (route.name !== "channel" || route.channelId !== channel.id) navigate(channelPath(channel.guild_id ?? null, channel.id));
  const draft = threadDraft(channel.id);
  if (!getDraft(draft)) {
    const text = getDraft(channel.id);
    setDraft(channel.id, "");
    setDraft(draft, text);
  }
  useUIState.getState().setSidePanel(channel.id, { kind: "createThread", origin, account });
}

export function openCreatePoll(channel: Channel) {
  openModal((close) => <PollDialog channel={channel} onClose={close} />);
}

const NitroGift = lazy(() => import("@/views/billing/gifting/NitroGift"));

export function GiftDialog({ channel, panel, onClose }: CreationProps & { panel: GiftPanel }) {
  const [input, setInput] = useState("");
  const [existing, setExisting] = useState(false);
  const current = useChannel(channel.id);
  const enabled = useGiftEnabled(current ?? channel);
  const selected = useSelectedChannelId();
  const drafts = useDraftStore((state) => state.drafts);
  const recipient = giftRecipient(current ?? channel);
  const active = enabled && !!current && current.type === channel.type && panel.recipientId === recipient?.id;
  useEffect(() => {
    if (!active) return onClose();
    try { panel.assertCurrent(); } catch { onClose(); }
  }, [active, panel, drafts, selected, onClose]);
  if (!active) return null;
  if (!existing || !recipient) return <Suspense fallback={null}><NitroGift panel={panel} recipient={recipient} onClose={onClose}
    onExisting={() => setExisting(true)} /></Suspense>;

  const link = giftLink(input);
  const add = () => {
    try { panel.assertCurrent(); } catch { return onClose(); }
    if (link) setDraft(channel.id, appendGift(getDraft(channel.id), link));
    onClose();
  };
  return <Modal size="small" title={t("TW4JV0")} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={() => setExisting(false)}>{t("13/7kX")}</Button>
    <Button disabled={!link} onClick={add}>Add to draft</Button>
  </>}>
    <div className="composerCreationForm">
      <Text>{t("xHzRub", { recipientDisplayName: `@${recipient.username}` })}</Text>
      <TextInput autoFocus label={t("qS+yMo")} autoComplete="off" spellCheck={false}
        placeholder="https://discord.gift/…" value={input} onChange={setInput}
        error={input.trim() && !link ? t("NaQLEx") : undefined} />
    </div>
  </Modal>;
}

export function openGift(channel: Channel) {
  let open = true;
  const panel = giftPanel(channel, () => open);
  if (!panel) return;
  openModal((close) => <GiftDialog channel={channel} panel={panel} onClose={() => { open = false; close(); }} />);
}
