import { Button, Modal } from "@/components/common";
import { t } from "@/i18n";
import { useLurkingStore } from "@/stores/lurking";
import { useRelationshipStore } from "@/stores/relationship";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";

export function confirmStranger(check: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    function finish(accept: boolean) {
      if (settled) return;
      settled = true;
      offUser();
      offSession();
      offRequest();
      close();
      resolve(accept);
    }
    function changed() {
      try { check(); } catch { finish(false); }
    }
    const cancel = () => finish(false);
    const close = openModal(() => <Modal size="small" title={t("eJzSDT")} subtitle={t("GB4jUw")}
      onClosing={cancel} onClose={cancel} footer={<>
        <Button variant="secondary" autoFocus onClick={cancel}>{t("ETE/oC")}</Button>
        <Button onClick={() => finish(true)}>{t("MMlhsr")}</Button>
      </>} />);
    const offUser = useUserStore.subscribe(changed);
    const offSession = useLurkingStore.subscribe(changed);
    const offRequest = useRelationshipStore.subscribe(changed);
    changed();
  });
}
