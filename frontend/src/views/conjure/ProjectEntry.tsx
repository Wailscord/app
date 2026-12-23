import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Popout, Tooltip, cx } from "@/components/common";
import { MagicWandIcon } from "@/icons";
import { t } from "@/i18n";
import { onRouteChange } from "@/router";
import { useSettingsModal } from "@/views/settings/store";
import { useProjectAccess, useProjectSessionKey } from "./projects";
import { ProjectFinder } from "./ProjectList";

function Wand() {
  const [shown, show] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const settings = useSettingsModal(s => s.open);
  const close = useCallback(() => show(false), []);
  useLayoutEffect(() => {
    if (!shown) return;
    if (settings) { close(); return; }
    return onRouteChange(close);
  }, [shown, settings, close]);
  function restore() {
    close();
    button.current?.focus({ preventScroll: true });
  }
  return <Popout shouldShow={shown} position="bottom" align="right" animation="none" ignoreModalClicks
    onRequestOpen={() => show(true)} onRequestClose={restore} renderPopout={() => <ProjectFinder close={restore} />}>
    <div className="cjWand"><Tooltip text={t("uk6jhJ")} position="bottom">
      <button ref={button} type="button" className={cx("tbtn_clickable", shown && "tbtn_selected")} aria-label={t("uk6jhJ")}
        aria-haspopup="dialog" aria-expanded={shown}><MagicWandIcon size="sm" /></button>
    </Tooltip></div>
  </Popout>;
}

export function ProjectEntry() {
  const key = useProjectSessionKey();
  return useProjectAccess() ? <Wand key={key} /> : null;
}
