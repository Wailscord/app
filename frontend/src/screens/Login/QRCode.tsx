import { memo } from "react";
import { proxied } from "@/platform/native";
import { encodeQR, qrPath } from "./qr";
import "./qrCode.css";

export const QRCode = memo(function QRCode({ url, size, overlay = true }: { url: string; size: number; overlay?: boolean }) {
  const matrix = encodeQR(url, "M"), width = matrix.length;
  return <>
    <svg className="qrCode" width={size} height={size} viewBox={`0 0 ${width} ${width}`} shapeRendering="crispEdges" aria-hidden>
      <path fill="#ffffff" d={`M0 0h${width}v${width}H0z`} />
      <path fill="#000000" d={qrPath(matrix)} />
    </svg>
    {overlay && <div className="qrCodeOverlay" aria-hidden>
      <img className="qrCodeLogo" src={proxied("https://discord.com/assets/dd05fd1ea37e7747.png")} alt="" />
    </div>}
  </>;
});
