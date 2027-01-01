import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Spinner } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, useLocale, type MessageKey } from "@/i18n";
import { ArrowAngleRightUpIcon, DownloadIcon, ExperimentalCheckpointIcon, GiftIcon, SendMessageIcon, UnknownGameIcon } from "@/icons";
import { surrogateToName } from "@/markdown/emoji";
import { AppService } from "@/platform/native";
import { useExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { useRelationshipStore } from "@/stores/relationship";
import { applicationIconURL } from "@/utils/cdn";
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
import { emojiSource, GuildIcon } from "./StatsSlide";
import type { Recap, Stats } from "./types";
import "./summary.css";

interface Props {
  data: Recap;
  user: User;
  session: CheckpointSession;
}

function Total({ label, value }: { label: MessageKey; value?: number | null }) {
  const locale = useLocale();
  return <div><dt className="heading-md/semibold">{t(label)}</dt><dd className="cp-total">{Math.round(value ?? 0).toLocaleString(locale)}</dd></div>;
}

function Favorite({ label, name, icon }: { label: MessageKey; name?: string; icon?: ReactNode }) {
  return <div className="cp-favorite"><dt className="heading-md/semibold">{t(label)}</dt>
    <dd title={name}><span className="cp-favorite-icon">{icon ?? <UnknownGameIcon size={name ? "md" : "lg"} color="currentColor" />}</span>
      <span className="heading-xl/medium">{name || t("PoWNfe")}</span></dd></div>;
}

function Totals({ stats: { voice, messages, guilds, emojis, games } }: { stats: Stats }) {
  const top = guilds.guilds[0], emoji = emojis.emojis[0], game = games.games[0]?.game;
  const icon = game?.icon_hash && applicationIconURL(game.id, game.icon_hash, 80);
  return <dl>
    <Total label="MSrV9z" value={voice.total_voice_minutes} /><Total label="hhh11L" value={messages.num_messages_sent} />
    <Total label="f5S+pt" value={top?.num_days_interacted} /><Favorite label="8XPMJj" name={top?.guild.name} icon={top && <GuildIcon guild={top.guild} size={40} />} />
    <Total label="xVSlv3" value={emojis.num_emojis_sent} /><Favorite label="3sARW7" name={emoji && `:${emoji.id ? emoji.name : surrogateToName(emoji.name) ?? emoji.name}:`} icon={emoji && <img src={emojiSource(emoji, 40)} alt="" />} />
    <Total label="y2Y1DD" value={games.total_days_played} /><Favorite label="RbT4Zq" name={game?.name} icon={icon && <img src={icon} alt="" />} />
  </dl>;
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
    <button className="cp-button cp-cta cp-filled" type="button" disabled={saving} onClick={() => { if (session.current()) setForward(true); }}>
      {t("I3ltXO")}<ArrowAngleRightUpIcon size="refresh_sm" color="currentColor" />
    </button>
    {images && <button className="cp-button cp-cta" type="button" disabled={saving} aria-busy={saving} onClick={save}>
      {t("R3BPH+")}{saving ? <Spinner /> : <DownloadIcon size="refresh_sm" color="currentColor" />}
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
      <h2 tabIndex={-1} ref={focusTitle} aria-label={t("ASrTAc")} className="display-lg"><span><ExperimentalCheckpointIcon color="currentColor" />{t("ir6nEQ")}</span>{t("y4M1na")}</h2>
      {stats ? <Totals stats={stats} /> : <><p className="heading-xxl/medium">{t("GL+yOs")}</p><CardActions {...props} format={1} panel={picture} /></>}
    </div>
  </section>;
}

function focusTitle(element: HTMLElement | null) { element?.focus({ preventScroll: true }); }

export function ShareCards(props: Props) {
  const [selected, setSelected] = useState<Format>(0);
  const name = useId();
  const target = useRef<HTMLDivElement>(null);
  return <section className="cp-share">
    <header>
      <h2 tabIndex={-1} ref={focusTitle} aria-label={t("P5zyko")} className="display-lg"><span><ExperimentalCheckpointIcon color="currentColor" />{t("ir6nEQ")}</span>{t("RDE0Sc")}</h2>
      <p className="heading-xxl/medium">{t("KXDPot")}</p>
    </header>
    <div className="cp-formats" role="radiogroup" aria-label={t("KXDPot")}>
      {formats.map(([format, key]) => <label key={format} className="cp-format">
        <div ref={selected === format ? target : null}><Preview data={props.data} user={props.user} format={format} /></div>
        <input type="radio" name={name} checked={selected === format} aria-label={t(key)} onChange={() => setSelected(format)} />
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
