import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { Button, Checkbox, cx, Popout, RadioGroup, Text } from "@/components/common";
import type { ModalInput } from "@/discord/interactionModal";
import { allowedFiles, fileTypeError, uploadHint } from "@/discord/uploadInput";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, FileUpIcon, TrashIcon, XSmallIcon } from "@/icons";
import { getChannel, getCurrentUser, useGuild } from "@/stores";
import { rgbHex } from "@/utils/profileColors";
import { openUploadError } from "@/views/composer/uploadErrors";
import { fileLimitMB, fileProblem, limitLabel } from "@/views/forum/files";
import { CustomColor } from "@/views/guilds/settings/GuildAppearance";
import "./interactionInputs.css";

interface Shared { input: ModalInput; disabled: boolean }

export function RadioInput({ input, value, label, disabled, onChange }: Shared & { value: string | null; label?: string; onChange(value: string | null): void }) {
  const options = input.options?.map((option) => ({ value: option.value, label: option.label, description: option.description })) ?? [];
  return <>
    <RadioGroup options={options} value={value ?? ""} disabled={disabled} aria-label={label} onChange={onChange} />
    {input.required === false && value != null && <Button className="interactionClear" size="small" variant="secondary" disabled={disabled} onClick={() => onChange(null)}>{t("5uAtZN")}</Button>}
  </>;
}

export function CheckboxInput({ input, values, label, disabled, onChange }: Shared & { values: string[]; label?: string; onChange(values: string[]): void }) {
  const full = values.length >= (input.max_values ?? input.options?.length ?? 1);
  return <div role="group" aria-label={label} className="interactionChoices">
    {input.options?.map(({ value, label, description }) => <Checkbox key={value} checked={values.includes(value)} description={description}
      disabled={disabled || full && !values.includes(value)}
      onChange={(checked) => onChange(checked ? [...values, value] : values.filter((item) => item !== value))}>{label}</Checkbox>)}
  </div>;
}

export function ColorInput({ value, label, required, disabled, errorId, onChange }: {
  value: number | null; label?: string; required: boolean; disabled: boolean; errorId?: string; onChange(value: number | null): void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const shown = value == null ? t("c+eVbX") : rgbHex(value).toUpperCase();
  return <div className="interactionColor" data-invalid={errorId ? "" : undefined}>
    <Popout position="bottom" align="left" renderPopout={({ closePopout }) => <CustomColor color={value ?? 0} onChange={onChange} close={closePopout} />}>
      <button ref={button} type="button" className="interactionColorButton wc-focus-ring" disabled={disabled} aria-haspopup="dialog"
        aria-required={required} aria-invalid={!!errorId} aria-describedby={errorId} aria-label={label ? t("IprHdI", { label, value: shown }) : undefined}>
        <span className="interactionSwatch" aria-hidden style={value == null ? undefined : { backgroundColor: shown }} />
        <Text tag="span" color={value == null ? "text-subtle" : "text-default"}>{shown}</Text>
      </button>
    </Popout>
    {!required && value != null && <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("VkKicb")} disabled={disabled}
      onClick={() => { onChange(null); button.current?.focus(); }} />}
  </div>;
}

function FilePreview({ file, single, disabled, remove }: { file: File; single: boolean; disabled: boolean; remove(): void }) {
  const [url, setURL] = useState<string>();
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const next = URL.createObjectURL(file);
    setURL(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <div className={cx("interactionFile", single && "single")}>
    {url ? <img src={url} alt="" /> : <FileUpIcon size="sm" color="var(--icon-subtle)" />}
    <Text tag="span" variant={single ? "body-md/medium" : "body-xs/medium"} lineClamp={1}>{file.name || t("ZMirp0")}</Text>
    <Button size="small" variant="icon-only" icon={TrashIcon} aria-label={t("N86XcP")} disabled={disabled} onClick={remove} />
  </div>;
}

export function FileInput({ input, files, channelId, disabled, invalid, onChange }: Shared & {
  files: File[]; channelId: string; invalid: boolean; onChange(files: File[]): void;
}) {
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const guild = useGuild(getChannel(channelId)?.guild_id);
  const min = input.min_values ?? 1, max = input.max_values ?? 1;
  const allowed = allowedFiles(input.file_types);
  const limit = fileLimitMB(getCurrentUser()?.premium_type, guild);
  function add(added: File[]) {
    if (!added.length || disabled) return;
    if (files.length + added.length > max) return openUploadError({ title: t("wOr6hB"), help: t("dy6viJ", { maxValues: max }) });
    const problem = fileProblem(added, 0, limit);
    if (problem) return openUploadError(problem);
    if (!allowed.accepts(added.map((file) => file.name))) return openUploadError(fileTypeError(allowed.label));
    onChange([...files, ...added]);
  }
  const drop = (event: DragEvent) => { event.preventDefault(); event.stopPropagation(); setDropping(false); add(Array.from(event.dataTransfer.files)); };
  const preview = (file: File, index: number) => <FilePreview key={index} file={file} single={max === 1} disabled={disabled} remove={() => onChange(files.toSpliced(index, 1))} />;
  if (max === 1 && files.length === 1) return preview(files[0], 0);
  return <div className="interactionUpload" data-dropping={dropping || undefined} data-invalid={invalid || undefined} onDrop={drop}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDropping(true); } }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false); }}>
    {files.length >= max ? <div className="interactionUploadPrompt"><CircleCheckIcon size="refresh_sm" color="var(--icon-strong)" />
      <Text color="text-strong">{t("0PhgpK")}</Text><Text variant="body-xs/normal" color="text-muted">{t("HYg2Hn")}</Text></div>
      : <div className="interactionUploadPrompt"><FileUpIcon size="refresh_sm" color="var(--icon-strong)" />
        {dropping ? <Text color="text-strong">{t("8OJlsH")}</Text> : <>
          <Text color="text-muted">{tx("y68I8P", { maxValues: max, onClick: "", $link: (children, key) =>
            <button key={key} type="button" className="interactionBrowse" aria-invalid={invalid} aria-describedby={hintId} disabled={disabled} onClick={() => picker.current?.click()}>{children}</button> })}</Text>
          <Text id={hintId} variant="body-xs/normal" color="text-muted">{uploadHint(min, max, allowed.label, limitLabel(limit))}</Text>
        </>}
      </div>}
    {files.length > 0 && <div className="interactionFiles">{files.map(preview)}</div>}
    <input ref={picker} type="file" hidden multiple={max > 1} accept={allowed.extensions.map((extension) => `.${extension}`).join(",") || undefined}
      onChange={(event) => { add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
  </div>;
}
