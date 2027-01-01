import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Text, cx } from "@/components/common";
import { announce } from "@/components/common/announce";
import { t } from "@/i18n";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import type { BoardEditor } from "../boardEditor";
import type { MyProfile } from "./useMyProfile";

function Notice({ visible, emphasized, text, shownText, hiddenText, children }: {
  visible: boolean; emphasized?: boolean; text: string; shownText: string; hiddenText?: string; children: ReactNode;
}) {
  const [present, setPresent] = useState(visible);
  const was = useRef(false);
  if (visible && !present) setPresent(true);
  useEffect(() => {
    if (visible === was.current) return;
    was.current = visible;
    const message = visible ? shownText : hiddenText;
    if (!message) return;
    const timer = setTimeout(announce, 300, message);
    return () => clearTimeout(timer);
  }, [visible, shownText, hiddenText]);
  if (!present) return null;
  return <footer className={cx("up-boardSave pe-save", emphasized && "is-emphasized", !visible && "is-leaving")} inert={!visible}
    onAnimationEnd={(event) => { if (!visible && event.target === event.currentTarget) setPresent(false); }}>
    <Text variant="body-sm/normal" color="none">{text}</Text>
    <div className="pe-saveActions">{children}</div>
  </footer>;
}

export function SaveBar({ board, own }: { board: BoardEditor; own: MyProfile }) {
  const previewing = own.preview.active, dirty = !previewing && (board.dirty || own.dirty);
  const pending = board.pending || own.saving;
  async function save() {
    if (await own.save() && board.dirty) await board.save();
  }
  return <>
    <Notice visible={previewing} text={t("X0ir7L")} shownText={t("X0ir7L")} hiddenText={t("ZcyFYa")}>
      <Button size="small" variant="secondary" onClick={own.preview.exit}>{t("V3S9WW")}</Button>
      <NitroButton size="small" onClick={openNitroPurchase}>{t("pj0XBN")}</NitroButton>
    </Notice>
    <Notice visible={dirty} emphasized={board.emphasized || own.emphasized} text={t("/lQiX/")} shownText={t("0Y/qkL")}>
      <Button size="small" variant="secondary" disabled={pending || !dirty} onClick={() => { board.reset(); own.reset(); }}>{t("yBZMsQ")}</Button>
      <Button size="small" disabled={pending || !dirty || !own.valid || board.dirty && !board.valid} submitting={pending} onClick={() => void save()}>{t("R3BPH+")}</Button>
    </Notice>
  </>;
}
