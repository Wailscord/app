import { useEffect, useRef, useState } from "react";
import { Button, Text, TextInput } from "@/components/common";
import { t, tx } from "@/i18n";
import { CameraIcon, PlusSmallIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { useUserStore } from "@/stores/user";
import { UnreadableImage } from "@/utils/imageType";
import { imageError } from "@/views/menus/imageError";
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
  onError: (message: string) => void;
  setReading: (reading: boolean) => void;
  disabled: boolean;
}

async function readGuildIcon(file: File): Promise<string> {
  if (file.size === 0) throw new Error(t("vBtxEK"));
  if (file.size > 10 * 1024 * 1024) throw new Error(t("KNp9Md"));
  const knownType = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (!knownType && !/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error(t("azO1Pe"));
  const image = await createImageBitmap(file).catch((cause: unknown) => {
    throw new UnreadableImage({ cause });
  });
  try {
    const canvas = document.createElement("canvas");
    const side = Math.min(image.width, image.height);
    const size = Math.min(512, side);
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("B2hGAG"));
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL();
  } finally {
    image.close();
  }
}

export function ServerIconInput({ icon, onChange, onError, disabled, setReading }: IconProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  async function upload(file: File) {
    setReading(true);
    onError("");
    try {
      onChange(await readGuildIcon(file));
    } catch (error) {
      onError(imageError(error));
    } finally { setReading(false); }
  }
  return <div className="guilds-iconInput">
    <input type="file" hidden ref={fileInput} accept="image/png,image/jpeg,image/webp" onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void upload(file);
    }} />
    <button type="button" className="createServerIcon wc-focus-ring" disabled={disabled} aria-label={t("DWB2YZ")}
      onClick={() => fileInput.current?.click()}>
      {icon ? <img src={icon} width={80} height={80} alt={t("R5crQF")} /> : <>
        <CameraIcon size="md" />
        <Text tag="span" variant="body-xs/semibold" color="none">{t("3UB9ad")}</Text>
        <span className="createServerPlus"><PlusSmallIcon size="sm" /></span>
      </>}
    </button>
    {icon && <Button variant="link" size="small" onClick={() => onChange(null)} disabled={disabled}>{t("x8AlTm")}</Button>}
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
