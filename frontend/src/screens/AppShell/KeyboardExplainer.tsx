import { Anchor, Button, Heading, KeyCombo, Modal, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { defaultKeybinds } from "@/keybinds";
import { getCurrentUserId } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { timestampFromId } from "@/utils/snowflake";
import { openModal } from "@/views/menus/shared";
import "./keyboardExplainer.css";

const seenKey = "keyboardNavigationExplainerModalSeen";
const article = "https://support.discord.com/hc/articles/1500000056121";
const day = 86_400_000;
let presses = 5;

const shortcut = (name: "shortcuts" | "switcher") => defaultKeybinds.find(({ value }) => value === name)?.shortcut ?? "";

function Explainer({ close }: { close(): void }) {
  return <Modal className="keyboardExplainer" size="small" aria-label={t("oQA/OB")} onClose={close} footer={<Button autoFocus size="small" onClick={close}>{t("BddRzS")}</Button>}>
    <Heading variant="heading-xl/semibold">{tx("V4fxrp", { tab: (_, key) => <KeyCombo key={key} shortcut="Tab" /> })}</Heading>
    <Text variant="body-md/normal">{t("oQA/OB")}</Text>
    <ul>
      <li><KeyCombo shortcut={shortcut("shortcuts")} /><Text variant="body-md/normal">{t("43Qn2r")}</Text></li>
      <li><KeyCombo shortcut={shortcut("switcher")} /><Text variant="body-md/normal">{t("zJg4FY")}</Text></li>
    </ul>
    <Text variant="body-md/normal">{tx("EWFVSW", { link: article, $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
  </Modal>;
}

export function countTabPress(event: KeyboardEvent) {
  if (event.ctrlKey || event.altKey || event.metaKey || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
  presses = Math.max(presses - 1, 0);
  const account = getCurrentUserId();
  if (presses || !account || Date.now() - timestampFromId(account) < day || readJSON<unknown>(seenKey, false) === true) return;
  writeJSON(seenKey, true);
  openModal((close) => <Explainer close={close} />);
}
