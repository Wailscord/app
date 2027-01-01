import { useState } from "react";
import { Clickable, cx } from "@/components/common";
import { TextButton } from "@/components/common/TextButton";
import { t } from "@/i18n";
import { GroupIcon, PencilIcon } from "@/icons";
import { ImageSelector } from "@/views/settings/ProfileImagePicker";
import "./groupIconEditor.css";

interface Props {
  src: string | null;
  petite?: boolean;
  disabled?: boolean;
  className?: string;
  onChange(icon: string | null): void;
}

export function GroupIconEditor({ src, petite = false, disabled = false, className, onChange }: Props) {
  const [picking, setPicking] = useState(false);
  const size = petite ? 32 : 64;
  return <div className={cx("groupIconEditor", petite && "petite", className)}>
    <Clickable className="groupIconButton" aria-label={t("0qPSMV")} aria-disabled={disabled} onClick={() => { if (!disabled) setPicking(true); }}>
      {src ? <img src={src} alt="" className="groupIconImage" /> : <span className="groupIconImage groupIconPlaceholder"><GroupIcon size="custom" width={size} height={size} color="currentColor" /></span>}
      <span className="groupIconPencil"><PencilIcon size={petite ? "xs" : "refresh_sm"} color="currentColor" /></span>
    </Clickable>
    {src && !petite && <TextButton variant="critical" textVariant="body-sm/medium" disabled={disabled} onClick={() => onChange(null)}>{t("uY+Nk/")}</TextButton>}
    {picking && <ImageSelector group field="avatar" canAnimate onChange={onChange} close={() => setPicking(false)} />}
  </div>;
}
