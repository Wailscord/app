import { useState, type ReactNode } from "react";
import { Layer, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { MoreVerticalIcon } from "@/icons";
import { HeaderIcon, HeaderMenuContext } from "./HeaderIcon";

function HeaderSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEscapeLayer(onClose);
  return <Layer>
    <div className="scrim menuLayer menuSheetScrim" role="none" onClick={onClose} />
    <div className="layer menuLayer menuSheet"><div className="menu" role="group" aria-label={t("Xm41aV")}>
      <div className="menuScroller scroller-base scroller-thin"><HeaderMenuContext value={onClose}>{children}</HeaderMenuContext></div>
    </div></div>
  </Layer>;
}

export function HeaderMenu({ badge, children }: { badge?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <HeaderIcon icon={MoreVerticalIcon} label={t("UKOtz+")} badge={badge} selected={open} aria-expanded={open} onClick={() => setOpen(true)} />
    {open && <HeaderSheet onClose={() => setOpen(false)}>{children}</HeaderSheet>}
  </>;
}
