import { useEffect } from "react";
import { Button, Text, cx } from "@/components/common";
import { announce } from "@/components/common/announce";
import { t } from "@/i18n";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import type { BoardEditor } from "../boardEditor";
import type { MyProfile } from "./useMyProfile";

export function SaveBar({ board, own }: { board: BoardEditor; own: MyProfile }) {
  const previewing = own.preview.active, dirty = !previewing && (board.dirty || own.dirty);
  const pending = board.pending || own.saving;
  useEffect(() => { if (dirty) announce(t("0Y/qkL")); }, [dirty]);
  useEffect(() => { if (previewing) announce(t("X0ir7L")); }, [previewing]);
  if (previewing) return <footer className="up-boardSave pe-save"><Text variant="body-sm/normal" color="none">{t("X0ir7L")}</Text>
    <div className="pe-saveActions"><Button size="small" variant="secondary" onClick={own.preview.exit}>{t("V3S9WW")}</Button>
    <NitroButton size="small" onClick={openNitroPurchase}>{t("pj0XBN")}</NitroButton></div>
  </footer>;
  if (!dirty) return null;
  async function save() {
    if (await own.save() && board.dirty) await board.save();
  }
  return <footer className={cx("up-boardSave pe-save", (board.emphasized || own.emphasized) && "is-emphasized")}>
    <Text variant="body-sm/normal" color="none">{t("/lQiX/")}</Text>
    <div className="pe-saveActions"><Button size="small" variant="secondary" disabled={pending} onClick={() => { board.reset(); own.reset(); }}>{t("yBZMsQ")}</Button>
    <Button size="small" disabled={pending || !own.valid || board.dirty && !board.valid} submitting={pending} onClick={() => void save()}>{t("R3BPH+")}</Button></div>
  </footer>;
}
