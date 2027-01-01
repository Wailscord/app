import { useRef, useState } from "react";
import { Button } from "@/components/common";
import { ImageIcon } from "@/icons";
import { t } from "@/i18n";
import { decodable, detectImageType, readImageData, UnreadableImage } from "@/utils/imageType";
import { imageError } from "@/views/menus/imageError";

export async function readGuildSpaceImage(file: File): Promise<string> {
  if (file.size > 10_485_760) throw new Error(t("KNp9Md"));
  if (!/\.(jpe?g|jfif|png|gif|webp|avif)$/i.test(file.name)) throw new Error(t("azO1Pe"));
  const type = await detectImageType(file);
  if (!type) throw new UnreadableImage();
  if (file.type && file.type !== "application/octet-stream" && type !== file.type) throw new Error(t("azO1Pe"));
  return decodable(await readImageData(file, type));
}
export function GuildSpaceImageInput({ disabled, onChange }: { disabled: boolean; onChange: (image: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <>
    <Button size="small" variant="overlay-secondary" icon={ImageIcon} disabled={disabled || busy} onClick={() => input.current?.click()}>{t("EN+0gW")}</Button>
    <input ref={input} hidden type="file" accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif" disabled={disabled || busy} onChange={async (event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      setBusy(true);
      setError("");
      try { onChange(await readGuildSpaceImage(file)); }
      catch (cause) { setError(imageError(cause)); }
      finally { setBusy(false); }
    }} />
    {error && <span role="alert">{error}</span>}
  </>;
}
