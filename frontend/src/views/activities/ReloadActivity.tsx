import { useState } from "react";
import { Button, Checkbox, Modal } from "@/components/common";
import { t } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { openModal } from "@/views/menus/shared";

const HIDDEN = "wailscord:hide-activity-reload-warning";

function ReloadActivity({ reload, close }: { reload(): void; close(): void }) {
  const [hide, setHide] = useState(false);
  return <Modal title={t("ye21jI")} subtitle={t("hbagWD")} onClose={close}
    footerInput={<Checkbox checked={hide} onChange={setHide}>{t("wGAwOS")}</Checkbox>} footer={<>
    <Button variant="secondary" onClick={close}>{t("B8pz37")}</Button>
    <Button onClick={() => { if (hide) writeJSON(HIDDEN, true); close(); reload(); }}>{t("makWn9")}</Button>
  </>} />;
}

export function confirmActivityReload(reload: () => void) {
  if (readJSON(HIDDEN, false)) reload();
  else openModal((close) => <ReloadActivity reload={reload} close={close} />);
}
