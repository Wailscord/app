import { useEffect, useState } from "react";
import { Anchor, Avatar, Button, Modal, Spinner } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { NitroWheelIcon, UserIcon } from "@/icons";
import type { SquadPlan } from "@/stores/actions/billing";
import { DiscordAPIError } from "@/stores/actions/messages";
import { loadSquad, removeSquadSeat, squadHelp, squadSeats, type SquadRoster } from "@/stores/actions/premiumGroup";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useRelationship } from "@/stores/relationship";
import { displayName, userAvatarURL } from "@/utils";
import { SharePicker } from "../billing/SharePicker";
import { SquadPlanActions } from "../nitroSubscription/SquadPlanActions";
import { InlineNotice } from "./ui";
import "./squadMembership.css";

type Seat = SquadRoster["members"][number];
interface Props { session: PrivatePanelSession; plan?: SquadPlan; refresh(): void }
function labels(status: number, owner: boolean): [MessageKey, MessageKey] {
  switch (status) {
    case 3: return owner ? ["KME8Q6", "1sNA+Y"] : ["mCwdPj", "wH9NYG"];
    case 8: return owner ? ["4flKoC", "Q++BmO"] : ["IDyd1e", "8MfYhr"];
    case 2: case 6: case 7: return owner ? ["cfeFEt", "5+LPUW"] : ["Duq8zp", "MHn/D6"];
    default: return owner ? ["NRCfnQ", "lvnrnb"] : ["xiUjMF", "2HEyqG"];
  }
}
function SeatRow({ user, own, label, action, click }: {
  user?: User; own?: boolean; label?: MessageKey; action?: MessageKey; click?: () => void;
}) {
  const relationship = useRelationship(user?.id ?? "");
  const name = user ? displayName(user, undefined, relationship) : t("/x7DVG");
  return <div className="squadSeat" data-pending={label === "1RH5t9" || undefined}>
    <div>{user ? <Avatar size={24} src={userAvatarURL(user)} /> : <span className="squadSeatEmpty"><UserIcon size="xxs" /></span>}
      <span className="squadSeatName" title={name}>{name}{own && ` (${t("LuZzxn")})`}</span>
      {label && <span className="squadSeatRole"> · {t(label)}</span>}
    </div>
    {action && click && <button className="squadSeatAction" aria-label={`${t(action)}: ${name}`} onClick={click}>{t(action)}</button>}
  </div>;
}

function SeatReview({ session, roster, seat, close, refresh }: {
  session: PrivatePanelSession; roster: SquadRoster; seat: Seat; close(): void; refresh(): void;
}) {
  const self = seat.user.id === session.account, pending = seat.accepted === null;
  const [preview, setPreview] = useState(self);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"accepted" | "failure">();
  const args = { memberName: displayName(seat.user, undefined, useRelationship(seat.user.id)), premiumGroupProductName: t("aFBQ3d"), cooldownMonths: 12 };
  if (error === "accepted") return <Modal title={t("grjTat")} subtitle={t("VgTgGu")} onClose={refresh}
    footer={<Button variant="secondary" onClick={refresh}>{t("+YO9kw")}</Button>} />;
  if (preview) return <Modal title={t("4e7WtF")} subtitle={t("3kVEg0", args)} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("UFHNtO")}</Button>
    <Button onClick={() => setPreview(false)}>{t("3PatSz")}</Button>
  </>}>
    <ul className="squadPerks">{(["SS87rQ", "kpMomJ", "KjrZ8Z", "Nn1lJy", "W180bY", "3BtVbk"] as const).map((key) =>
      <li key={key}><NitroWheelIcon size="sm" />{t(key)}</li>)}</ul>
  </Modal>;
  async function submit() {
    if (busy) return;
    setBusy(true);
    try { await removeSquadSeat(session, roster, seat); refresh(); }
    catch (e) { setError(pending && e instanceof DiscordAPIError && e.code === 100125 ? "accepted" : "failure"); }
    finally { setBusy(false); }
  }
  const done = error ? refresh : close;
  return <Modal title={t(self ? "IrvJHs" : pending ? "U439m2" : "MJIHXY", args)} onClose={done} dismissable={!busy}
    subtitle={t(self ? "cQDYKU" : pending ? "Sv6+Ox" : "gMyQrH", args)} footer={error ? <Button onClick={refresh}>{t("BddRzS")}</Button> : <>
      {self && <Button variant="secondary" disabled={busy} onClick={close}>{t("UFHNtO")}</Button>}
      <Button variant="danger" onClick={submit} submitting={busy}>{t(self ? "cY+Oob" : pending ? "2blqtw" : "dlr8CX")}</Button>
    </>}>
    {error && <InlineNotice type="critical" role="alert">{t("rTU7/z")}</InlineNotice>}
  </Modal>;
}

function PlanCard({ session, roster, refresh }: { session: PrivatePanelSession; roster: SquadRoster; refresh(): void }) {
  const [action, setAction] = useState<Seat | "invite">();
  const owner = roster.owner.id === session.account;
  const mine = roster.members.find((row) => row.user.id === session.account);
  const [ending, setEnding] = useState(false);
  const [title, description] = ending && owner ? ["KME8Q6", "sv43VQ"] as const : labels(roster.plan.status, owner);
  const primaryName = displayName(roster.owner, undefined, useRelationship(roster.owner.id));
  const args = { primaryName, totalSeats: squadSeats, premiumGroupProductName: t("aFBQ3d"), endDate: roster.plan.end, helpCenterLink: squadHelp };
  const invite = () => setAction("invite"), close = () => setAction(undefined);
  return <section className="squadMembership">
    <header>{t("aFBQ3d")}<span>{t("oW0eUd")}</span></header>
    <div className="squadColumns">
      <div className="squadDescription">
        <h2>{t(title, args)}</h2>
        <p>{tx(description, { ...args, $link: (children, key) => <Anchor key={key} href={squadHelp}>{children}</Anchor> })}</p>
        {owner ? <SquadPlanActions session={session} planId={roster.plan.id} refresh={refresh} onOfferApplied={setEnding}
          invite={<Button fullWidth disabled={!roster.canInvite} onClick={invite}>{t("Tcmclj")}</Button>} />
          : <Button variant="secondary" onClick={() => setAction(mine)}>{t("NCu2JD")}</Button>}
      </div>
      <div className="squadSeats">
        <h3>{t("oqw/KW")}</h3>
        {owner && <p>{t("/a/UoP", { usedSeats: roster.members.length, totalSeats: squadSeats })}</p>}
        <SeatRow user={roster.owner} own={owner} label="vc2xys" />
        {roster.members.map((seat) => <SeatRow key={seat.user.id} user={seat.user} label="mnt50A" own={seat === mine}
          action={owner ? "N86XcP" : undefined} click={() => setAction(seat)} />)}
        {roster.invited.map((seat) => <SeatRow key={seat.user.id} user={seat.user} label="1RH5t9" action="2blqtw" click={() => setAction(seat)} />)}
        {Array.from({ length: roster.available }, (_, i) => <SeatRow key={i} action={roster.canInvite ? "O15JWp" : undefined} click={invite} />)}
      </div>
    </div>
    {action === "invite" ? <SharePicker roster={roster} session={session} close={close} refresh={refresh} />
      : action && <SeatReview session={session} roster={roster} seat={action} close={close} refresh={refresh} />}
  </section>;
}

export function SquadMembership({ session, plan, refresh }: Props) {
  const [roster, setRoster] = useState<SquadRoster | null>();
  useEffect(() => {
    let mounted = true;
    void loadSquad(session, plan).then((value) => { if (mounted) setRoster(value); }, () => { if (mounted) setRoster(null); });
    return () => { mounted = false; };
  }, [session, plan]);
  if (roster === undefined) return <div className="billingFeedback"><Spinner aria-label={t("pfChQr")} /></div>;
  if (!roster) return <div className="billingFeedback" role="alert">{t("5mlOCW")}<Button size="small" variant="secondary" onClick={refresh}>{t("w3ND8L")}</Button></div>;
  return <PlanCard roster={roster} session={session} refresh={refresh} />;
}
