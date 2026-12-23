import { useMemo, useRef, type RefObject } from "react";
import { AnchoredLayer, Button, Text, useClickOutside, useEscapeLayer, useFocusLock } from "@/components/common";
import { CircleInformationIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useUserSetting } from "@/stores/userSettings";
import { getEffectiveTheme } from "@/views/settings/prefs";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { StickerAnimation } from "@/views/expression/StickerImage";
import dark from "./data/mentionWarning-dark.json?url";
import light from "./data/mentionWarning-light.json?url";
import { useSendWarning } from "./sendChecks";
import "./sendWarning.css";

function WarningForm({ layer, anchor }: { layer: RefObject<HTMLDivElement | null>; anchor: RefObject<HTMLElement | null> }) {
  const open = useSendWarning((s) => s.open);
  const form = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const theme = useUserSetting(getEffectiveTheme);
  const refs = useMemo(() => [layer, anchor], [layer, anchor]);
  const cancel = () => open?.answer(false);
  useFocusLock(form);
  useEscapeLayer(cancel);
  useClickOutside(refs, cancel);
  if (!open) return null;
  return <div ref={form} role="dialog" aria-labelledby="content-warning-popout-label" tabIndex={-1} className="contentWarningPopout">
    <div className="contentWarningBody">
      {open.mentions && <div className="contentWarningArt">
        <StickerAnimation src={theme === "light" ? light : dark} size={200} play={!reduced} />
      </div>}
      <div className="contentWarningContent">
        <div className="contentWarningHeader">{t("mY3Y38")}</div>
        <Text id="content-warning-popout-label" variant="body-sm/normal">{open.body}</Text>
        <div className="contentWarningButtons">
          <div>
            <Button variant="secondary" onClick={cancel}>{t("fsBWmS")}</Button>
            <Text variant="body-xs/normal" className="contentWarningHint">{tx("0LzVPZ")}</Text>
          </div>
          <div>
            <Button autoFocus onClick={() => open.answer(true)}>{t("KJnHq3")}</Button>
            <Text variant="body-xs/normal" className="contentWarningHint">{tx("khjqdH")}</Text>
          </div>
        </div>
      </div>
    </div>
    {open.footer && <div className="contentWarningFooter">
      <CircleInformationIcon size="xs" color="currentColor" />
      <Text variant="body-sm/normal">{open.footer}</Text>
    </div>}
  </div>;
}

export function SendWarning({ channelId, anchor }: { channelId: string; anchor: RefObject<HTMLElement | null> }) {
  const layer = useRef<HTMLDivElement>(null);
  const visible = useSendWarning((s) => s.open?.channelId === channelId);
  if (!visible) return null;
  return <AnchoredLayer target={anchor} layerRef={layer} position="top" align="center" spacing={8}>
    {() => <WarningForm layer={layer} anchor={anchor} />}
  </AnchoredLayer>;
}
