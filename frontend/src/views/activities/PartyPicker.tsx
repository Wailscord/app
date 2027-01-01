import { useState } from "react";
import { Button, Heading, Modal, SearchBar, Text } from "@/components/common";
import { t } from "@/i18n";
import { assetURL } from "@/utils";
import { useRecipients, type InviteRecipient } from "./activityInvite";
import { Recipient } from "./Recipient";

interface Props {
  account: string;
  app: { id: string; name: string };
  send(row: InviteRecipient): Promise<void>;
  onClose(): void;
}

export function PartyPicker({ account, app, send: invite, onClose }: Props) {
  const [query, search] = useState("");
  const [limit, setLimit] = useState(40);
  const [selected, select] = useState<InviteRecipient>();
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rows = useRecipients(account, app.id, query, limit, "party");
  const title = t("2tN7ih", { name: app.name });
  async function send(row: InviteRecipient) {
    if (busy || sent.includes(row.key)) return;
    setBusy(true);
    try {
      await invite(row);
      setSent([...sent, row.key]);
    } catch { setFailed(true); }
    finally { setBusy(false); select(undefined); }
  }
  if (selected) return <Modal key="confirm" title={title} size="small" onClose={() => select(undefined)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => select(undefined)}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void send(selected)}>{t("BcAABv")}</Button>
  </>}>
    <div className="activityInviteReview">
      <Heading variant="heading-md/semibold"><bdi>{selected.label}</bdi></Heading>
      {selected.detail && <Text color="text-subtle"><bdi>{selected.detail}</bdi></Text>}
      <Text>{selected.user ? "This sends a direct message with your game invitation." : "Everyone in this conversation can see and use your invitation."}</Text>
    </div>
  </Modal>;
  return <Modal key="choose" title={title} subtitle={<>{t("qSHshq")}: {app.id}</>} onClose={onClose}>
    <SearchBar query={query} onChange={(value) => { search(value); setLimit(40); }} placeholder={t("5h0QOP")} autoFocus />
    {failed && <Text color="text-feedback-critical" role="alert">{t("I9hCsP")}</Text>}
    <div className="activityInviteList scroller-thin" onScroll={({ currentTarget: list }) => {
      if (rows.length === limit && list.scrollHeight - list.scrollTop - list.clientHeight < 120) setLimit(limit + 40);
    }}>
      {!rows.length && <div className="activityInviteEmpty" role="status" aria-label={t("FVJt+8")}
        style={{ backgroundImage: `url("${assetURL("05207174d5432737.svg")}")` }} />}
      {rows.map((row, i) => <div key={row.key}>
        {row.playing && !i && rows.some((other) => !other.playing) &&
          <Text className="activityInviteHeader" variant="body-xs/semibold" color="text-muted">{t("HBJiRR", { name: app.name })}</Text>}
        {!row.playing && rows[i - 1]?.playing && <Text className="activityInviteHeader" variant="body-xs/semibold" color="text-muted">{t("Jf0OOQ")}</Text>}
        <div className="activityInviteRow clickable" onClick={() => { if (sent.includes(row.key)) return; setFailed(false); select(row); }}>
          <Recipient row={row} />
          <Button size="small" variant="secondary" disabled={sent.includes(row.key)}>{t(sent.includes(row.key) ? "i6A1Xw" : "6F9ivu")}</Button>
        </div>
      </div>)}
    </div>
  </Modal>;
}
