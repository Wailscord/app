import { Fragment } from "react";
import { t } from "@/i18n";
import { useKeyboardDragging } from "./keyboardDrag";
import { KeyCombo } from "./Misc";
import { Text } from "./Text";
import "./keyboardDragHelp.css";

const hints = [["cs/HVH", "Spacebar", "Enter"], ["dmMqay", "up", "down"], ["1ioMJQ", "esc"]] as const;

export function KeyboardDragHelp() {
  if (!useKeyboardDragging()) return null;
  return <div className="keyboardDragHelp"><div className="keyboardDragHelp-panel">
    {hints.map(([label, ...keys], index) => <Fragment key={label}>
      {index > 0 && <span className="keyboardDragHelp-separator" />}
      <Text variant="body-md/semibold" className="keyboardDragHelp-name">{t(label)}</Text>
      {keys.map((key) => <KeyCombo key={key} shortcut={key} className="keyboardDragHelp-key" />)}
    </Fragment>)}
  </div></div>;
}
