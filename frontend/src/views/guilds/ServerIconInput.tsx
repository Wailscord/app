import { useEffect, useId, useRef, useState } from "react";
import { Text, TextButton, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { useUserStore } from "@/stores/user";
import { CropImage } from "@/views/settings/ProfileImagePicker";
import "./serverCreation.css";

export function useServerSession(onClose: () => void, account?: string) {
  const [session] = useState(() => {
    const { currentUserId, authSession } = useUserStore.getState();
    return { currentUserId: account ?? currentUserId, authSession };
  });
  const sameSession = (state: typeof session) => state.currentUserId === session.currentUserId && state.authSession === session.authSession;
  const active = useUserStore(sameSession);
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  return { active, sameSession };
}

interface IconProps {
  icon: string | null;
  onChange: (icon: string | null) => void;
  disabled: boolean;
}

function EmptyIcon() {
  const mask = useId();
  return <svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true">
    <mask id={mask}><rect width="80" height="80" fill="white" /><circle cx="68" cy="12" r="15.6" fill="black" /></mask>
    <circle cx="40" cy="40" r="39" fill="none" stroke="currentColor" strokeWidth="2" pathLength="32" strokeDasharray="1" strokeDashoffset=".5" mask={`url(#${mask})`} />
    <circle cx="68" cy="12" r="12" fill="var(--brand-500)" />
    <path d="M73.33 11.41h-4.74V6.67h-1.18v4.74h-4.74v1.18h4.74v4.74h1.18v-4.74h4.74v-1.18Z" fill="white" />
    <g fill="currentColor">
      <circle cx="40" cy="33" r="4" />
      <path d="M48 26h-1.93c-.67 0-1.3-.33-1.66-.89l-.82-1.22A2 2 0 0 0 41.93 23h-3.86a2 2 0 0 0-1.66.89l-.82 1.22A2 2 0 0 1 33.93 26H32a2 2 0 0 0-2 2v11c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V28a2 2 0 0 0-2-2Zm-8 13a6 6 0 1 1 0-12 6 6 0 0 1 0 12Z" />
    </g>
  </svg>;
}

export function ServerIconInput({ icon, onChange, disabled }: IconProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  return <div className="guilds-iconInput">
    <input type="file" hidden ref={fileInput} accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => {
      setFile(event.currentTarget.files?.[0]);
      event.currentTarget.value = "";
    }} />
    <button type="button" className="createServerIcon wc-focus-ring" disabled={disabled} aria-label={t("DWB2YZ")}
      onClick={() => fileInput.current?.click()}>
      {icon ? <img src={icon} width={80} height={80} alt={t("R5crQF")} /> : <>
        <EmptyIcon />
        <Text tag="span" variant="body-xs/semibold" color="none">{t("3UB9ad")}</Text>
      </>}
    </button>
    {icon && <TextButton textVariant="body-sm/medium" onClick={() => onChange(null)} disabled={disabled}>{t("x8AlTm")}</TextButton>}
    {file && <CropImage field="guild-icon" file={file} canAnimate={false} onClose={() => setFile(undefined)}
      onApply={(next) => { onChange(next); setFile(undefined); }} />}
  </div>;
}

const guidelinesURL = "https://discord.com/guidelines";

export function ServerNameInput({ name, setName, label = t("dBih7e"), disabled }: {
  name: string; setName: (name: string) => void; label?: string; disabled: boolean;
}) {
  return <TextInput label={label} value={name} onChange={setName} autoFocus required maxLength={100} disabled={disabled}
    error={name.length > 0 && name.trim().length < 2 ? t("IHAlh1") : undefined}
    helperText={tx("2bprXx", {
      guidelinesURL, $link: (children, key) => <a key={key} {...contentLink(guidelinesURL)}>{children}</a>,
    })} />;
}
