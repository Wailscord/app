import { useRef, type ReactNode } from "react";
import { cx } from "@/components/common";
import { ImageFileUpIcon } from "@/icons";
import "./imageUploader.css";

export const imageTypes = ".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif";

interface Props {
  src?: string;
  hint: string;
  label?: string;
  icon?: ReactNode;
  showIcon?: boolean;
  disabled?: boolean;
  concealed?: boolean;
  accept?: string;
  className?: string;
  onFile?(file: File): void;
  onOpen?(): void;
}

export function ImageUploader({ src, hint, label = hint, icon, showIcon, disabled, concealed, accept = imageTypes, className, onFile, onOpen }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return <div className={cx("imageUploader", className)} data-disabled={disabled}>
    {onFile && <input ref={input} hidden type="file" accept={accept} disabled={disabled} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) onFile(file);
    }} />}
    <button type="button" className="imageUploaderInner wc-focus-ring" aria-label={label} aria-hidden={concealed} tabIndex={concealed ? -1 : undefined}
      disabled={disabled} onClick={() => onOpen ? onOpen() : input.current?.click()}>
      {src && <img src={src} alt="" />}
      <span className="imageUploaderHint">{hint}</span>
    </button>
    {showIcon && <span className="imageUploaderIcon" aria-hidden>{icon ?? <ImageFileUpIcon size="custom" width={18} height={18} />}</span>}
  </div>;
}
