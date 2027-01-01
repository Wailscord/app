import { t } from "@/i18n";

interface Props {
  src: string;
  alt: string;
  zoomed: boolean;
  failed: boolean;
  onError(): void;
  onToggle(x?: number, y?: number): void;
}

export function ViewerImage({ src, alt, zoomed, failed, onError, onToggle }: Props) {
  if (failed) return <span role="alert">{t("+ITMYX")}</span>;
  return <button className="mediaViewerImage" aria-label={t(zoomed ? "vOFof8" : "Kt4gZ6")} aria-pressed={zoomed}
    onClick={({ detail, clientX, clientY }) => detail ? onToggle(clientX, clientY) : onToggle()}>
    <img src={src} alt={alt} draggable={false} onError={onError} />
  </button>;
}
