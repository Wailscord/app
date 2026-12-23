import { useEffect, useState } from "react";
import { Anchor, Avatar, Button, Modal, Spinner } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { DiscordAPIError } from "@/stores/actions/messages";
import { squadHelp as helpCenterLink } from "@/stores/actions/premiumGroup";
import { useRelationship } from "@/stores/relationship";
import { useCurrentUser, useUser } from "@/stores/user";
import { assetURL, displayName, userAvatarURL } from "@/utils";
import { openSettings } from "@/views/settings/store";
import { usePrivateOffer } from "./privateOffer";
import { reviewSquadInvite, SquadInviteClosed, squadSource, useSquadStatus, watchSquadInvite, type SquadSource } from "./squad";
import { SystemRow } from "./SystemRow";
import "./squad.css";

const reviewArt = "https://cdn.discordapp.com/assets/content/e73f685093cfc29d516c588ba27f23a1e03e9dbe02edcbe92a7ac79170c1931d.png";
const activationArt = "https://cdn.discordapp.com/assets/content/b0bb3929d31ac9ae0bf431b4b92ee6c334165d518a03e286a9d664691750ad04.png";
const settings = () => openSettings("subscriptions");
type Review = Awaited<ReturnType<typeof reviewSquadInvite>>;
type Failure = [MessageKey, MessageKey];

function failure(error: unknown, sent: boolean): Failure {
  const code = error instanceof DiscordAPIError ? error.code : undefined;
  if (sent && (code === 100125 || error instanceof SquadInviteClosed && error.status === "accepted")) return ["grjTat", "VgTgGu"];
  if (code === 10013 || error instanceof DiscordAPIError && error.status === 404 || error instanceof SquadInviteClosed && error.status === "removed") {
    return ["yGTLxP", "7/qtoL"];
  }
  if (sent || !code) return ["UleS91", "rTU7/z"];
  switch (code) {
    case 100132: return ["wMo6/n", "C08r8L"];
    case 100133: case 100129: return ["Um4ml+", "Fm8iss"];
    case 100128: return ["anKEqI", "67BbUf"];
    case 100135: return ["VH7zHG", "s47Jqb"];
    case 100137: return ["agSoQJ", "YhJsq4"];
    default: return ["Kpg/uU", "GrEzlX"];
  }
}

function ReviewInvite({ source, name, close }: { source: SquadSource; name: string; close(): void }) {
  const me = useCurrentUser();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState<Failure>();
  const [activated, setActivated] = useState(false);
  const [busy, setBusy] = useState(false);
  const { sent } = source;
  const args = { primaryName: name, memberName: name, premiumGroupProductName: t("aFBQ3d"), cooldownMonths: 12 };
  useEffect(() => {
    let mounted = true;
    void reviewSquadInvite(source, () => mounted).then((value) => {
      if (mounted) setReview(value);
    }, (reason) => { if (mounted) setError(failure(reason, sent)); });
    return () => { mounted = false; };
  }, [source, sent]);
  async function submit() {
    if (!review || busy || !source.current()) return;
    setBusy(true);
    try {
      await review.confirm();
      if (sent) close();
      else setActivated(true);
    } catch (reason) { setError(failure(reason, sent)); }
    finally { setBusy(false); }
  }
  const learnMore = <Anchor className="button secondary squadLearn" href={helpCenterLink}>{t("IO+nlU")}</Anchor>;
  if (error) return <Modal title={t(error[0], args)} onClose={close} footer={error[0] === "grjTat"
    ? <Button variant="secondary" onClick={() => { close(); settings(); }}>{t("+YO9kw")}</Button>
    : <>{!sent && learnMore}<Button onClick={close}>{t("BddRzS")}</Button></>}>
    <div role="alert">{t(error[1], args)}</div>
  </Modal>;
  if (!review || !me) return <Modal aria-label={t("pfChQr")} onClose={close}><Spinner /></Modal>;
  if (activated) return <Modal title={t("QWljxE")} className="squadActivated" onClose={close} footer={
    <Button fullWidth onClick={() => { close(); navigate("/store"); }}>{t("EL9m2H")}</Button>}>
    <div className="squadActivatedProfile">
      <img src={proxied(activationArt)} alt="" />
      <div><Avatar src={userAvatarURL(me)} size={40} />{displayName(me)}</div>
    </div>
    <p>{t(review.existing ? "axh0pl" : "+KAArL", args)}</p>
  </Modal>;
  if (sent) return <Modal title={t("U439m2")} subtitle={t("Sv6+Ox", args)} onClose={close} dismissable={!busy} footer={
    <Button variant="danger" submitting={busy} onClick={submit}>{t("2blqtw")}</Button>} />;
  const title = t(review.existing ? "0Yxz12" : "UjA5k8", args);
  return <Modal className="squadReview" aria-label={title} onClose={close} dismissable={!busy} footer={<>
    {learnMore}<Button className="squadCTA" icon={NitroWheelIcon} submitting={busy} onClick={submit}>{t("odQeh3")}</Button>
  </>}>
    <div className="squadReviewHero"><img width={216} height={144} src={proxied(reviewArt)} alt="" /></div>
    <span className="squadBeta">{t("oW0eUd")}</span>
    <h2>{title}</h2>
    <p>{tx(review.existing ? "YjSsdH" : "qkFeBP", args)}</p>
  </Modal>;
}

function inviteCopy(sent: boolean, status: NonNullable<ReturnType<typeof useSquadStatus>>): [MessageKey, MessageKey] {
  switch (status) {
    case "pending": return sent ? ["5uwv8J", "AmE0B/"] : ["ssge1y", "MkcdX8"];
    case "accepted": return sent ? ["K37xCB", "W7e/z1"] : ["ssge1y", "fTAcw3"];
    case "removed": case "missing": return sent ? ["YLvraS", "BHxlIR"] : ["AmLUw+", "7XAuyg"];
    case "error": return ["UleS91", "rTU7/z"];
  }
}

interface Props { message: Message; channel: Channel; compact: boolean }
function InviteCard({ message, compact, source }: Pick<Props, "message" | "compact"> & { source: SquadSource }) {
  const { sent } = source;
  const peerId = sent ? source.member : source.primary;
  const peer = useUser(peerId), relationship = useRelationship(peerId);
  const status = useSquadStatus(source);
  const [open, setOpen] = useState<SquadSource>();
  useEffect(() => watchSquadInvite(source), [source]);
  if (!peer) return null;
  if (!status) return <Spinner />;
  const name = displayName(peer, undefined, relationship);
  const values = { senderName: name, receiverName: name, premiumGroupProductName: t("aFBQ3d"), helpCenterLink };
  const pending = status === "pending";
  const [heading, body] = inviteCopy(sent, status);
  return <SystemRow message={message} compact={compact} timestamp={false} icon={<NitroWheelIcon size="md" />} accessory={
    <div className="squadInvite">
      <img src={assetURL("3b0cd1fe84ffaa66.svg")} width={144} height={124} alt="" />
      <div>
        <span className="squadBeta">{t("oW0eUd")}</span>
        <h2>{t(heading, values)}</h2>
        {tx(body, { ...values,
          $link: (children, key) => <button key={key} className="squadSettings" onClick={settings}>{children}</button>,
        })}
        {(!sent || pending || status === "removed") && <div className="squadInviteActions">
          <Button variant={sent ? "secondary" : "brand"} className={sent ? undefined : "squadCTA"} icon={sent ? undefined : NitroWheelIcon}
            onClick={() => { if (source.current()) setOpen(source); }} disabled={!pending}>{t(sent ? "eYHh+z" : "rjuKse")}</Button>
        </div>}
      </div>
      {open === source && <ReviewInvite source={source} name={name} close={() => setOpen(undefined)} />}
    </div>}>
    {tx(sent ? "MkcFjx" : "51Kv/4", { ...values,
      $link: (children, key) => <Anchor key={key} href={helpCenterLink}>{children}</Anchor>,
    })}
  </SystemRow>;
}

export function PremiumGroupInvite({ message, channel, compact }: Props) {
  const source = usePrivateOffer(message, channel, squadSource);
  return source ? <InviteCard message={message} compact={compact} source={source} /> : null;
}
