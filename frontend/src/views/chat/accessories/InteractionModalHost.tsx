import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Field, InputWrapper, Modal, Text, TextArea, TextInput, useFieldIds } from "@/components/common";
import { fieldError, initialAnswers, readInteractionModal, required, submittedComponents, submittedFiles, type Answer, type InteractionModal, type ModalInput } from "@/discord/interactionModal";
import { t, tx } from "@/i18n";
import { CircleInformationIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { getChannel, getUser, onDispatch } from "@/stores";
import { submitInteractionModal } from "@/stores/actions";
import { uploadFiles } from "@/views/composer/fileTransfer";
import { CheckboxInput, ColorInput, FileInput, RadioInput } from "./interactionInputs";
import { InteractionSelect } from "./InteractionSelect";
import "./interactionModal.css";

interface InputProps {
  modal: InteractionModal;
  input: ModalInput;
  value: Answer;
  label?: string;
  description?: string;
  disabled: boolean;
  error?: string;
  onChange: (value: Answer) => void;
}

function FormInput({ modal, input, value, label = input.label, description, disabled, error, onChange }: InputProps) {
  const ids = useFieldIds();
  const props = { label, description, disabled, required: required(input), error };
  if (input.type === 19) return <Field {...props} ids={ids}>
    <FileInput input={input} files={value as File[]} channelId={modal.channel_id} disabled={disabled} invalid={!!error} onChange={onChange} />
  </Field>;
  if (input.type === 21) return <Field {...props} ids={ids}>
    <RadioInput input={input} value={value as string | null} label={label} disabled={disabled} onChange={onChange} />
  </Field>;
  if (input.type === 22) return <Field {...props} ids={ids}>
    <CheckboxInput input={input} values={value as string[]} label={label} disabled={disabled} onChange={onChange} />
  </Field>;
  if (input.type === 23) return <Checkbox checked={value === true} disabled={disabled} description={description} onChange={onChange}>{label}</Checkbox>;
  if (input.type === 28) return <Field {...props} ids={ids}>
    <ColorInput value={value as number | null} label={label} required={required(input)} disabled={disabled} errorId={error ? ids.errorId : undefined} onChange={onChange} />
  </Field>;
  if (typeof value === "string") {
    const text = { ...props, value, onChange, minLength: input.min_length, maxLength: input.max_length ?? 4000, placeholder: input.placeholder, autoComplete: "off" };
    return input.style === 2 ? <TextArea {...text} rows={4} showCharacterCount /> : <TextInput {...text} />;
  }
  return <Field {...props} ids={ids}>
    <InputWrapper disabled={disabled} error={!!error}>
      <InteractionSelect component={input} context={modal} selected={value as string[]} onChange={onChange} disabled={disabled} id={ids.controlId}
        label={label} descriptionId={description ? ids.descriptionId : undefined} errorId={error ? ids.errorId : undefined} />
    </InputWrapper>
  </Field>;
}

function InteractionForm({ modal, onClose }: { modal: InteractionModal; onClose: () => void }) {
  const [answers, setAnswers] = useState(() => initialAnswers(modal.components ?? []));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const app = modal.applicationName ?? getUser(modal.application_id)?.username ?? modal.application_id;
  useEffect(() => {
    body.current?.querySelector<HTMLElement>("input, textarea, [role=combobox]")?.focus();
    return () => pending.current?.abort();
  }, []);

  async function submit() {
    if (pending.current || !modal.components) return;
    setAttempted(true);
    for (const [input, value] of answers) {
      if (fieldError(input, value)) {
        requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
        return;
      }
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const files = submittedFiles(answers);
      const channel = files.length ? getChannel(modal.channel_id) : undefined;
      if (files.length && !channel) throw new Error(t("VCsUJu"));
      const uploads = channel && await uploadFiles(channel, files.map((file) => ({ file })), "command", {
        signal: controller.signal, check: () => controller.signal.throwIfAborted(),
      });
      await submitInteractionModal(modal, submittedComponents(modal.components, answers), controller.signal, uploads);
      onClose();
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : t("VCsUJu"));
      setBusy(false);
      pending.current = null;
    }
  }

  function renderInput(input: ModalInput, label?: string, description?: string) {
    const value = answers.get(input);
    if (value === undefined) return null;
    return <FormInput key={input.custom_id} modal={modal} input={input} label={label} description={description} value={value}
      error={attempted ? fieldError(input, value) : undefined} disabled={busy || !!input.disabled}
      onChange={(next) => {
        setError(undefined);
        setAnswers((previous) => new Map(previous).set(input, next));
      }} />;
  }

  return <Modal title={modal.title} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("4gTnU0")}</Button>
    {modal.components && <Button submitting={busy} disabled={busy} onClick={() => void submit()}>{t("uBFuok")}</Button>}
  </>}>
    <div className="interactionForm" ref={body} aria-busy={busy}>
      <div className="interactionNotice">
        <CircleInformationIcon size="sm" />
        <Text variant="body-sm/normal">{tx("dSTy/w", { applicationName: app })}</Text>
      </div>
      {modal.components?.map((section, index) => {
        if (section.type === 10) return <div key={section.id ?? index} className="markup"><Markdown nodes={parseMessage(section.content)} channelId={modal.channel_id} guildId={modal.guild_id ?? undefined} /></div>;
        if (section.type === 18) return renderInput(section.component, section.label, section.description);
        return section.components.map((input) => renderInput(input));
      })}
      {(!modal.components || error) && <div role="alert"><Text color="text-feedback-critical" variant="body-sm/normal">{error ?? t("VCsUJu")}</Text></div>}
    </div>
  </Modal>;
}

export function InteractionModalHost() {
  const [modal, setModal] = useState<InteractionModal | null>(null);
  useEffect(() => onDispatch(({ t: type, d }) => {
    if (type === "INTERACTION_MODAL_CREATE") {
      const next = readInteractionModal(d);
      if (next) setModal((current) => current?.id === next.id ? current : next);
    } else if (type === "READY" || type === "LOGOUT") setModal(null);
  }), []);
  return modal && <InteractionForm key={modal.id} modal={modal} onClose={() => setModal((current) => current === modal ? null : current)} />;
}
