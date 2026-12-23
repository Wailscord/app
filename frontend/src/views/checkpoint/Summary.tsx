import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Spinner } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, useLocale } from "@/i18n";
import { ArrowAngleRightUpIcon, DownloadIcon, ExperimentalCheckpointIcon, GiftIcon, SendMessageIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { useExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { useRelationshipStore } from "@/stores/relationship";
import { userName } from "@/utils/names";
import { ShareCard } from "@/views/chat/message/ShareCard";
import { giftPanel } from "@/views/billing/gifting/target";
import type { GiftPanel } from "@/views/billing/gifting/giftSale";
import { GiftDialog } from "@/views/composer/Creation";
import { imagesEnabled, type CheckpointSession } from "./access";
import { cardPalette, cardStats } from "./card";
import { CharacterArt } from "./CharacterArt";
import { CheckpointCard } from "./CheckpointCard";
import { eligibleSidekick, planCheckpointShare, sendNote, sidekickDM, type Format } from "./messages";
import type { Recap, Stats } from "./types";
import "./summary.css";

interface Props {
  data: Recap;
  user: User;
  session: CheckpointSession;
}

function Totals({ stats }: { stats: Stats }) {
  const locale = useLocale();
  const guild = stats.guilds.guilds[0];
  const cells = [
    ["MSrV9z", Math.round(stats.voice.total_voice_minutes)], ["hhh11L", stats.messages.num_messages_sent],
    ["f5S+pt", guild?.num_days_interacted ?? 0], ["8XPMJj", guild?.guild.name],
    ["xVSlv3", stats.emojis.num_emojis_sent], ["3sARW7", stats.emojis.emojis[0]?.name],
    ["y2Y1DD", stats.games.total_days_played], ["RbT4Zq", stats.games.games[0]?.game.name],
  ] as const;
  return <dl>{cells.map(([label, amount]) => <div key={label}>
    <dt>{t(label)}</dt><dd>{typeof amount === "number" ? amount.toLocaleString(locale) : amount || t("PoWNfe")}</dd>
  </div>)}</dl>;
}

const formats = [[1, "tUU3fe"], [0, "DZQzJn"], [2, "e2UHGT"]] as const;

function Preview({ format, data, user }: Pick<Props, "data" | "user"> & { format: Format }) {
  return <CheckpointCard character={format === 2 ? null : data.character} palette={cardPalette(data.character)}
    stats={format === 1 || !data.stats ? null : cardStats(data.stats)} user={user} />;
}

function CardActions({ data, user, session, format, panel }: Props & { format: Format; panel: RefObject<HTMLDivElement | null> }) {
  const images = useExperimentStore(imagesEnabled);
  const [forward, setForward] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  async function save() {
    const root = panel.current;
    if (!root || busy.current || !imagesEnabled() || !session.current()) return;
    busy.current = true; setSaving(true);
    const active = () => panel.current === root && imagesEnabled() && session.current();
    try {
      const { imageFor } = await import("./image");
      if (!active()) return;
      const base64 = await imageFor(root);
      if (active()) await AppService.saveCheckpointImage(session.account, session.sessionId, base64, session.signal);
    } catch { if (active()) showToast(t("8Ve/S0"), { kind: "error" }); }
    finally { busy.current = false; if (panel.current) setSaving(false); }
  }
  return <div className="cp-actions">
    <button className="cp-cta" type="button" disabled={saving} onClick={() => { if (session.current()) setForward(true); }}>
      {t("I3ltXO")}<ArrowAngleRightUpIcon size="sm" />
    </button>
    {images && <button className="cp-cta" type="button" disabled={saving} aria-busy={saving} onClick={save}>
      {t("R3BPH+")}{saving ? <Spinner /> : <DownloadIcon size="sm" />}
    </button>}
    {forward && <ShareCard title={t(data.stats ? "ILk9eQ" : "osZcXT")} close={() => setForward(false)}
      preview={<div className="cp-forward"><Preview format={format} data={data} user={user} /></div>}
      plan={(destinations, comment, cancelled) => planCheckpointShare(session, format, destinations, comment, cancelled)} />}
  </div>;
}

export function Summary(props: Props) {
  const { data: { stats, character } } = props;
  const picture = useRef<HTMLDivElement>(null);
  return <section className="cp-summary" aria-label={t("ASrTAc")}>
    <div className="cp-summary-figure" ref={picture}>{character && <CharacterArt character={character} />}</div>
    <div className="cp-results">
      <h2 tabIndex={-1} ref={focusTitle}><span><ExperimentalCheckpointIcon />{t("ir6nEQ")}</span>{t("y4M1na")}</h2>
      {stats ? <Totals stats={stats} /> : <><p>{t("GL+yOs")}</p><CardActions {...props} format={1} panel={picture} /></>}
    </div>
  </section>;
}

function focusTitle(element: HTMLElement | null) { element?.focus({ preventScroll: true }); }

export function ShareCards(props: Props) {
  const [selected, setSelected] = useState<Format>(0);
  const name = useId();
  const target = useRef<HTMLDivElement>(null);
  return <section className="cp-share">
    <h2 tabIndex={-1} ref={focusTitle} aria-label={t("P5zyko")}><span><ExperimentalCheckpointIcon />{t("ir6nEQ")}</span>{t("RDE0Sc")}</h2>
    <p>{t("KXDPot")}</p>
    <div className="cp-formats" role="radiogroup" aria-label={t("KXDPot")}>
      {formats.map(([format, key]) => <label key={format} className="cp-format">
        <div ref={selected === format ? target : null}><Preview data={props.data} user={props.user} format={format} /></div>
        <span><input type="radio" name={name} checked={selected === format} aria-label={t(key)} onChange={() => setSelected(format)} />{t(key)}</span>
      </label>)}
    </div>
    <CardActions {...props} format={selected} panel={target} />
  </section>;
}

type Friend = NonNullable<Stats["sidekick"]>["user"];

export function SidekickComposer({ session, user }: { session: CheckpointSession; user: Friend }) {
  const [note, setNote] = useState("");
  const [offer, setOffer] = useState<{ channel: Channel; panel: GiftPanel; revoke(): void }>();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const mounted = useRef(false), busy = useRef(false);
  const available = useRelationshipStore(() => eligibleSidekick(user.id));
  const blockGift = useExperimentBucket("2026-03-block-purchases") === 1;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (!available && offer) setOffer(undefined);
    return () => offer?.revoke();
  }, [available, offer]);
  if (!available) return null;
  const active = () => mounted.current && session.current() && eligibleSidekick(user.id);
  const label = sent ? t("fjcCk5") : t("0ZQw/X", { name: userName({ username: user.username, global_name: user.global_name ?? null }) });
  async function submit(gift: boolean) {
    if (!active() || busy.current || (!gift && (sent || !note.trim()))) return;
    busy.current = true; setSending(true);
    try {
      if (gift) {
        const dm = await sidekickDM(user.id, active);
        let open = true;
        const panel = dm && giftPanel(dm, () => open && active(), user.id);
        if (dm && panel) {
          setOffer({ channel: dm, panel, revoke: () => { open = false; } });
          return;
        }
      } else if (await sendNote(session, user.id, note, active)) {
        if (active()) { setSent(true); setNote(""); }
        return;
      }
      if (active()) showToast(t("fEptJP"), { kind: "error" });
    } catch { if (active()) showToast(t("fEptJP"), { kind: "error" }); }
    finally { busy.current = false; if (mounted.current) setSending(false); }
  }
  return <div className="cp-side-note">
    <textarea disabled={sent || sending} aria-label={label} placeholder={label} value={note} maxLength={250} onChange={e => setNote(e.target.value)} />
    {sent && <span className="hiddenVisually" role="status">{label}</span>}
    {offer && <GiftDialog channel={offer.channel} panel={offer.panel} onClose={() => { offer.revoke(); setOffer(undefined); }} />}
    {!blockGift && <button type="button" disabled={sending} aria-label={t("Ve9Ge6")} onClick={() => submit(true)}><GiftIcon size="sm" /></button>}
    <button type="button" aria-label={t("oeb1vg")} disabled={!note.trim() || sent || sending} onClick={() => submit(false)}><SendMessageIcon size="sm" /></button>
  </div>;
}
