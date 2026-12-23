import { Button, Modal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { leaveGuild } from "@/stores/actions/channels";
import { openModal } from "@/views/menus/shared";

export function openRegionBlocked({ id, name }: Guild) {
  openModal((close) => <Modal size="small" title={t("aCAiGl")} subtitle={tx("4cJV9S", { serverName: name })} onClose={close} footer={<>
    <Button variant="secondary" onClick={() => {
      close();
      leaveGuild(id).catch((error: unknown) => showToast(String(error), { kind: "error" }));
    }}>{t("J2TBi3")}</Button>
    <Button autoFocus onClick={close}>{t("TyCVIq")}</Button>
  </>} />);
}
