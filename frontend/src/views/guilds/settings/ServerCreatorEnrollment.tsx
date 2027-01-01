import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, Heading, Modal, Select, Spinner, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon, CircleXIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import type { CreatorAccess } from "@/stores/actions/serverCreatorAccess";
import { creatorTeamsUrl, paymentTeams, type PaymentTeam } from "@/stores/actions/serverCreatorPayments";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { openSettings } from "@/views/settings";
import type { CreatorProps } from "./ServerCreator";
import { CreatorMarketing, type Marketing } from "./ServerCreatorMarketing";

const support = "https://support.discord.com/hc/articles/";
export const creatorPolicyURL = support + "10575066024983";
const termsURL = support + "5330075836311";
export const consent = () => tx("+ALa7+", { fullTermsUrl: termsURL, creatorRevenuePolicyUrl: creatorPolicyURL });
type NoticeProps = { guild: Guild; access: CreatorAccess; session: PrivatePanelSession; reload(): void };
interface Eligibility {
  can_apply: boolean; sufficient: boolean; mfa?: boolean; age?: boolean; owner_age?: boolean; size?: boolean;
  safe_environment: boolean; engagement_healthy?: boolean; retention_healthy?: boolean;
  nsfw_properties: Record<string, unknown>; minimum_age_in_days?: number; minimum_size?: number; minimum_owner_age_in_years?: number;
  latest_request?: { state: "OPEN" | "REJECTED" | "APPROVED" | "ACTION_REQUIRED" };
  rejection?: { can_reapply_at?: string };
}

const base = (id: string) => `/guilds/${id}/creator-monetization`;

function RequireOwner({ guild, session, reload, close }: NoticeProps & { close(): void }) {
  const required = guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED");
  const [accepted, accept] = useState(false);
  const [team, choose] = useState<string>();
  const [saving, save] = useState(false);
  const [error, fail] = useState(false);
  const load = useCallback(async () => required ? (await paymentTeams(session)).filter((row) => row.payout_account_status === 4) : [], [required, session]);
  const { data: teams, failed, retry } = useShopRequest<PaymentTeam[]>(load);
  const empty = required && teams?.length === 0;
  const valid = accepted && (!required || teams?.some((row) => row.id === team));
  async function submit() {
    if (!valid || saving) return;
    save(true); fail(false);
    try {
      await session.request("POST", `${base(guild.id)}/ownership-transfer/onboarding`, { team_id: team });
      close(); reload();
    } catch { fail(true); }
    finally { save(false); }
  }
  return <Modal title={t(required ? "inJKQv" : "GfObDE")} dismissable={!saving} onClose={close}
    subtitle={!required ? undefined : empty ? tx("Jyy4pV") : t("U1Vz24")} footer={empty ?
      <Button onClick={() => openContentLink(creatorTeamsUrl)}>{t("JddVgE")}</Button> :
      <Button disabled={!valid} submitting={saving} onClick={submit}>{t("geKm7t")}</Button>}>
    <div className="creatorConsent">
      {required && !empty && (failed ? <Button onClick={retry}>{t("w3ND8L")}</Button> : !teams ? <Spinner aria-label={t("pfChQr")} /> :
        <Select disabled={saving} aria-label={t("QXf93A")} placeholder={t("QXf93A")} value={team} onChange={choose}
          options={teams.map((row) => ({ label: row.name, value: row.id }))} />)}
      <Checkbox checked={accepted} disabled={saving} onChange={accept}>{consent()}</Checkbox>
      {error && <Text color="text-feedback-critical" role="alert">{t("iLdiqY")}</Text>}
    </div>
  </Modal>;
}

function cooldown(iso?: string) {
  if (!iso) return;
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (minutes >= 43200) return t("kridzK", { months: Math.round(minutes / 43200) });
  if (minutes >= 10080) return t("EmoBD2", { weeks: Math.round(minutes / 10080) });
  if (minutes >= 1440) return t("k2UNz+", { days: Math.round(minutes / 1440) });
  if (minutes >= 60) return t("xCjYxK", { hours: Math.round(minutes / 60) });
  if (minutes > 0) return t("iXLF9W", { minutes });
}

function useAppeal({ guild, access, session }: Omit<NoticeProps, "reload">) {
  const [state, set] = useState<"busy" | "done" | "failed">();
  async function reapply() {
    if (state === "busy" || access.readOnly || !access.owner) return;
    set("busy");
    try { await session.request("POST", `${base(guild.id)}/enable-requests`); set("done"); }
    catch { set("failed"); }
  }
  return { state, reapply };
}

function Application({ eligibility, enrolling, ...props }: Omit<NoticeProps, "reload"> & { eligibility: Eligibility; enrolling?: boolean }) {
  const { access } = props;
  const { state, reapply } = useAppeal(props);
  const duration = cooldown(eligibility.rejection?.can_reapply_at);
  if (state === "failed") return <InlineNotice type="critical" role="alert">{t("iLdiqY")}</InlineNotice>;
  if (enrolling && (state === "done" || eligibility.latest_request?.state === "OPEN")) return <InlineNotice type="warning">{t("OrkTBn")}</InlineNotice>;
  if (access.reapplicationDisabled) return <InlineNotice type="warning">{tx(access.enabled ? "0o1Q+t" : "b6h59n", { communityGuidelineUrl: "https://discord.com/guidelines" })}</InlineNotice>;
  if (duration) return <InlineNotice type="warning">{tx("TvX207", { requestCooldownDuration: duration, creatorRevenuePolicyUrl: creatorPolicyURL })}</InlineNotice>;
  if (state === "done") return <InlineNotice type="warning">{t("MyJpJT")}</InlineNotice>;
  if (!eligibility.can_apply) return <InlineNotice type="warning">{t("rxI9sl")}</InlineNotice>;
  return <InlineNotice type="warning" action={{ text: t("YKw/NQ"), disabled: access.readOnly || state === "busy", onClick: () => void reapply() }}>{tx("wbVIUB")}</InlineNotice>;
}

export function CreatorNotices(props: NoticeProps) {
  const { guild, access, session } = props;
  const [show, setShow] = useState(access.owner && access.pending);
  const provisional = access.owner && !guild.features.includes("CREATOR_MONETIZABLE");
  const load = useCallback(() => session.request<Eligibility>("GET", `${base(guild.id)}/requirements`), [session, guild.id]);
  const { data } = useShopRequest(provisional ? load : null);
  const rejected = data?.latest_request?.state === "REJECTED";
  if (!rejected && !access.pending && !access.restricted) return null;
  return <div className="creatorNotice">
    {rejected ? <Application {...props} eligibility={data} /> : <InlineNotice type="warning" role="note">{t(access.pending ? "e2g9sW" : "rxI9sl")}</InlineNotice>}
    {show && <RequireOwner {...props} close={() => setShow(false)} />}
  </div>;
}

function Requirements({ info, navigate, close }: { info: Eligibility; navigate(destination: string): void; close(): void }) {
  const user = useCurrentUser();
  const age = info.minimum_age_in_days ?? 0;
  const safe = info.nsfw_properties && Object.keys(info.nsfw_properties).length === 0;
  const rows: [boolean | undefined, string, ReactNode, ReactNode?][] = [
    [info.safe_environment, t(info.safe_environment ? "1lGNPZ" : "D+gTJt"), tx("HFY0m6", { communityGuidelinesUrl: support + "360035969312" }),
      !info.safe_environment && <Button size="small" onClick={() => openContentLink("https://support.discord.com/hc/requests/new")}>{t("xU2fl+")}</Button>],
    [info.owner_age, t(info.owner_age ? "+F8haD" : "5BwC/O"), t("DW1Vae", { minimumOwnerAgeInYears: info.minimum_owner_age_in_years })],
    [info.size, t(info.size ? "j7wXWo" : "W0suNz"), t("up53zR", { minimumSize: info.minimum_size })],
    [info.age, t(info.age ? "mjbvWw" : "9BV6L6"), t("Zwv84O", { minimumAge: age && age % 7 === 0 ? t("EmoBD2", { weeks: age / 7 }) : t("k2UNz+", { days: age }) })],
    [info.engagement_healthy, t(info.engagement_healthy ? "Qw7qv4" : "b45kGG"), t("NbtjEC")],
    [info.retention_healthy, t(info.retention_healthy ? "Qvq39M" : "azHboI"), t("u4rCYO")],
    [safe, t(safe ? "bymfTb" : "718pRA"), t("5ZqX+j")],
    [info.mfa, t(info.mfa ? "NqVyFk" : "VcDNIV"), t("7NzkfV"), !info.mfa && <Button size="small" onClick={() => {
      close();
      if (user?.mfa_enabled) navigate("safety-permissions");
      else openSettings("account");
    }}>{t("BU4Diu")}</Button>],
  ];
  return <Modal title={t("3s47iN")} onClose={close}>
    {rows.filter(([ok]) => ok != null).sort(([a], [b]) => Number(a) - Number(b)).map(([ok, title, description, action]) =>
      <div key={title} className="creatorRequirement" data-completed={ok}>
        {ok ? <CircleCheckIcon size="custom" width={20} height={20} color="var(--brand-500)" secondaryColor="white" /> : <CircleXIcon size="custom" width={20} height={20} color="var(--icon-feedback-critical)" />}
        <div><Heading level={3} variant="heading-sm/medium">{title}</Heading><Text variant="body-sm/normal" color="interactive-text-default">{description}</Text></div>{action}
      </div>)}
  </Modal>;
}

function NewTerms({ busy, failed, accept, close }: { busy: boolean; failed: boolean; accept(): void; close(): void }) {
  return <Modal title={t("TP4GSt")} subtitle={tx("c0IsON", { termsURL })} dismissable={!busy} onClose={close} footer={<>
    <Button disabled={busy} variant="secondary" onClick={close}>{t("Jj8nUC")}</Button>
    <Button submitting={busy} onClick={accept}>{t("pC/ozD")}</Button>
  </>}>
    <ul className="creatorTerms">
      {([["UzDaWD", "IDk8Fz"], ["36/RiT", "CBzNtr"]] as const).map(([title, body]) => <li key={title}><img alt="" src={assetURL("6c311db40838eb17.svg")} />
        <div><Text variant="body-sm/semibold">{t(title)}</Text><Text variant="body-sm/normal" color="text-muted">{t(body)}</Text></div></li>)}
    </ul>
    <div className="creatorTermsNote">
      {failed && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{t("iLdiqY")}</Text>}
      <Text variant="body-xs/normal" color="text-muted">{tx("+oNl6x", { termsURL })}</Text>
    </div>
  </Modal>;
}

export function CreatorEnrollment({ guild, session, access, navigate, onState }: CreatorProps & { access: CreatorAccess; session: PrivatePanelSession }) {
  const [show, setShow] = useState(false);
  const [accepted, accept] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, fail] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; onState({ dirty: false, busy: false }); }; }, [onState]);
  useLayoutEffect(() => { onState({ dirty: false, busy: saving }); }, [onState, saving]);
  const path = base(guild.id);
  const load = useCallback(() => session.request<Eligibility>("GET", `${path}/requirements`), [session, path]);
  const marketing = useCallback(() => session.request<Marketing>("GET", `${path}/marketing/onboarding`), [session, path]);
  const { data: info, failed, retry } = useShopRequest(load);
  const { data: sections } = useShopRequest(marketing);
  const updated = info?.latest_request?.state === "ACTION_REQUIRED";
  const reviewed = info?.latest_request?.state === "REJECTED" || info?.latest_request?.state === "OPEN" || access.restricted;
  async function submit() {
    if (saving || submitted || !access.owner || access.readOnly || !(updated && show || accepted && info?.can_apply === true && !reviewed)) return;
    setSaving(true); fail(false);
    try {
      await session.request("POST", `${path}/${updated ? "accept-new-terms" : "accept-terms"}`);
      if (mounted.current) { setShow(false); setSubmitted(true); }
    } catch { fail(true); }
    finally { setSaving(false); }
  }
  if (failed) return <div className="guildSettingsRow"><Text role="alert">{t("+gWbn7")}</Text><Button onClick={retry}>{t("w3ND8L")}</Button></div>;
  if (!info) return <Spinner aria-label={t("pfChQr")} />;
  if (submitted) return <Text role="status">{t("MyJpJT")}</Text>;
  if (updated) return <div className="creatorSuspended"><Heading variant="heading-lg/semibold">{t("Ms33Ds")}</Heading><Text>{t("xK7oic")}</Text>
    <Tooltip text={access.owner ? null : t("VAIHXQ")}><span><Button disabled={access.readOnly || !access.owner} onClick={() => setShow(true)}>{t("ZXeJbS")}</Button></span></Tooltip>
    {show && <NewTerms busy={saving} failed={error} accept={submit} close={() => setShow(false)} />}
  </div>;
  return <CreatorMarketing sections={sections} session={session}>
    {reviewed ? <Application enrolling guild={guild} session={session} access={access} eligibility={info} /> : <>
      {info.can_apply && <Checkbox disabled={saving || access.readOnly} checked={accepted} onChange={accept}>{consent()}</Checkbox>}
      <Button icon={info.can_apply ? undefined : CircleErrorIcon} disabled={saving || access.readOnly || info.can_apply && !accepted} submitting={saving}
        onClick={() => info.can_apply ? void submit() : setShow(true)}>{t("NL5ZNS")}</Button>
      {error && <InlineNotice type="critical" role="alert">{t("iLdiqY")}</InlineNotice>}
    </>}
    {show && <Requirements info={info} navigate={navigate} close={() => setShow(false)} />}
  </CreatorMarketing>;
}
