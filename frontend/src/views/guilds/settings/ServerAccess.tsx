import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, Heading, Modal, Spinner, Text, Tooltip, TextButton } from "@/components/common";
import { SaveBar } from "./SaveBar";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { EnvelopeIcon, GlobeEarthIcon, LockIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { useCanReviewApplications } from "@/stores/actions/applicationReview";
import type { GuildProfileData } from "@/stores/actions/guilds";
import { DiscordAPIError } from "@/stores/actions/messages";
import {
  accessSession, loadAccess, loadAccessProfile, needsConfirmation, pendingApplications, saveAccess,
  type AccessChanges, type AccessConfirmation, type AccessSession,
} from "@/stores/actions/serverAccess";
import { discoveryChanged, loadDiscoveryEditor, validListing, type DiscoveryEditor } from "@/stores/actions/serverAccessDiscovery";
import {
  accessDraft, cleanEntries, enforcedAgeRestriction, formChange, listed, sameFields, sameList,
  type AccessDraft, type AccessSnapshot, type JoinMode,
} from "@/stores/actions/serverAccessPolicy";
import { useAccess } from "@/stores/channelAccess";
import { can } from "@/stores/permission";
import { useCurrentUser } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { ToggleSetting } from "@/views/settings/ui";
import { ProfileDetails } from "../ProfileDetails";
import { DiscoveryPanel } from "./DiscoveryPanel";
import { EnforcedAgeNotice, useEnforcedAge } from "./EnforcedAgeNotice";
import { AccessDiscovery, DiscoveryConsent } from "./ServerAccessDiscovery";
import { AccessEntries, AccessPreview, AccessQuestions } from "./ServerAccessForm";
import type { ServerEditorProps } from "./ServerEditor";
import "./serverAccess.css";

const modes = {
  invite: { title: "HQVS/L", description: "KzXzFa", icon: LockIcon },
  apply: { title: "LrFEYW", description: "kJj2oG", icon: EnvelopeIcon },
  discovery: { title: "lhOHL3", description: "pqQylS", icon: GlobeEarthIcon },
} as const;

function JoinOptions({ guild, mode, pick }: { guild: Guild; mode: JoinMode; pick: (mode: JoinMode) => void }) {
  const admin = useAccess(() => can(Permissions.ADMINISTRATOR, guild));
  const community = guild.features.includes("COMMUNITY");
  return <section>
    <Text tag="h3" variant="body-md/semibold" color="text-strong">{t("N+GnP2")}</Text>
    <Text variant="body-sm/medium" color="text-subtle" className="serverAccessHint">{tx("Y/jYwu", {
      helpdeskArticle: "https://support.discord.com/hc/articles/29729107418519",
      $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
    })}</Text>
    <div className="serverAccessModes" role="radiogroup" aria-label={t("N+GnP2")}>{(Object.keys(modes) as JoinMode[]).map((id) => {
      const { title, description, icon: Icon } = modes[id];
      const reason = id === "discovery" ? !community ? t("5TQ+eE") : !admin && !guild.features.includes(listed) ? t("iBpXPg") : ""
        : guild.features.includes(listed) && !admin ? t("LIZgwJ") : "";
      return <Tooltip key={id} text={reason} shouldShow={!!reason} position="bottom" labelChild={false}>
        <label className="serverAccessOption" data-active={mode === id} data-disabled={!!reason}>
          <input type="radio" name="serverAccessMode" className="hiddenVisually" checked={mode === id} disabled={!!reason}
            aria-label={[t(title), t(description), reason].filter(Boolean).join(", ")} onChange={() => pick(id)} />
          <Icon size="md" /><Text tag="strong" variant="body-md/semibold" color="none">{t(title)}</Text>
          <Text tag="span" variant="body-xs/medium" color="none">{t(description)}</Text>
        </label>
      </Tooltip>;
    })}</div>
  </section>;
}

function ServerRules({ guild, draft, change }: { guild: Guild; draft: AccessDraft; change: (draft: AccessDraft) => void }) {
  const values = cleanEntries(draft.rules);
  return <section>
    <ToggleSetting title={t("d21uOr")} subtitle={t("SzpUBF")} value={draft.requireTerms} onChange={(requireTerms) => change({ ...draft, requireTerms })} />
    {draft.requireTerms && <AccessPreview guild={guild} applying={false} fields={values.length ? [{ field_type: "TERMS", label: t("9suSIA"), required: true, values }] : []} />}
    <div className="serverAccessRules" inert={!draft.requireTerms}>
      <Text variant="body-sm/medium" color="text-muted">{t("XcAzbo")}</Text>
      <AccessEntries values={draft.rules} change={(rules) => change({ ...draft, rules })} disabled={!draft.requireTerms} />
    </div>
  </section>;
}

function Recruitment({ profile, checked, change, navigate }: {
  profile: GuildProfileData; checked: boolean; change: (checked: boolean) => void; navigate: ServerEditorProps["navigate"];
}) {
  const visible = profile.visibility === 1 || profile.visibility === 3;
  return <section className="serverAccessColumns">
    <div><ToggleSetting title={t("N/0232")} value={checked} disabled={!visible} onChange={change} />
      <Text variant="body-sm/normal" color="text-subtle">{t("3TSZYK")}</Text>
      {!visible && <Text variant="body-xs/normal" color="text-muted">{tx("Bk0VOi", { profileLink: (children, key) =>
        <button key={key} className="guildSafetyLink wc-focus-ring" onClick={() => navigate("profile")}>{children}</button> })}</Text>}
    </div>
    <div className="serverAccessRecruit"><div className="discovery-profile" inert>
      <ProfileDetails guild={{ ...profile, icon: profile.icon_hash ?? null, discovery_splash: profile.custom_banner_hash,
        approximate_presence_count: profile.online_count }} collapsed />
      <div className="discovery-profileAction"><Button fullWidth size="small" variant="success">{t("7XdMW2")}</Button></div>
    </div></div>
  </section>;
}

function Transition({ changes: { base, draft }, decision, review, close, confirm }: {
  changes: AccessChanges; decision: AccessConfirmation; review?: () => void; close: () => void; confirm: (decision: AccessConfirmation) => void;
}) {
  const count = decision.pending ?? 0;
  const enabling = draft.mode === "discovery" && base.mode !== "discovery";
  const [approval, setApproval] = useState<AccessConfirmation>();
  if (enabling && approval) return <DiscoveryConsent close={close} confirm={() => confirm({ ...approval, guidelines: true })} />;
  function approve(action?: AccessConfirmation["action"]) {
    const next = { ...decision, confirmed: true, action };
    if (enabling) setApproval(next); else confirm(next);
  }
  return <Modal title={count ? t("chV4Jb", { count }) : t("P3yCXJ")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    {count > 0 ? <><Button variant="danger" onClick={() => approve("REJECTED")}>{t("Gfg0rT")}</Button>
      {count <= 200 && <Button onClick={() => approve("APPROVED")}>{t("VWqCvL")}</Button>}</>
      : <Button onClick={() => approve()}>{t(enabling ? "qjtt/p" : "XYBEaV")}</Button>}
  </>}>
    <div className="serverAccessFields">
      {base.mode !== draft.mode && <div><Heading variant="heading-sm/semibold">{t(modes[draft.mode].title)}</Heading>
        <Text>{t(modes[draft.mode].description)}</Text></div>}
      {base.mode === "discovery" && !enabling && draft.mode !== base.mode && <Text>{t("VHHyFe")}</Text>}
      {base.mode === "apply" && draft.mode !== base.mode && <Text>{t("AHJddL")}: {t("pe/6Ma")}</Text>}
      {draft.mode !== "apply" && base.enabled && !draft.requireTerms && <Text>{t("d21uOr")}: {t("pe/6Ma")}</Text>}
      {base.restricted !== draft.restricted && <Text>{t("N9xEJF")}: {draft.restricted ? tx("iyQQ62", {
        helpArticleLink: "https://support.discord.com/hc/articles/1500005292701", $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
      }) : t("pe/6Ma")}</Text>}
      {count > 0 && <><Text>{t(count > 200 ? "EPoNRs" : "8+nq/G")}</Text>
        {review && <TextButton onClick={() => { close(); review(); }}>{t("szESVF")}</TextButton>}</>}
    </div>
  </Modal>;
}

function useExtras(session: AccessSession, mode: JoinMode, manual: boolean, canReview: boolean) {
  const [profile, setProfile] = useState<GuildProfileData>();
  const [visibility, setVisibility] = useState<number>();
  const [discovery, setDiscovery] = useState<DiscoveryEditor | null>();
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    async function read() {
      if (mode === "apply") {
        const [profile, count] = await Promise.all([loadAccessProfile(session), manual && canReview ? pendingApplications(session) : 0]);
        if (live) {
          setProfile((current) => current ?? profile);
          setVisibility((current) => current ?? profile.visibility);
          setPending(count);
        }
      } else if (mode === "discovery") {
        const discovery = await loadDiscoveryEditor(session);
        if (live) setDiscovery((current) => current ?? discovery);
      }
    }
    void read().catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session, mode, canReview, attempt]);
  const recruitment = mode === "apply" && profile?.visibility != null && visibility != null && profile.visibility !== visibility
    ? { from: profile.visibility, to: visibility } : undefined;
  return { profile, visibility, setVisibility, recruitment, discovery, setDiscovery, pending, failed, retry: () => setAttempt((n) => n + 1),
    clear: () => { setProfile(undefined); setVisibility(undefined); setDiscovery(undefined); setPending(0); } };
}

function useSubmit(session: AccessSession, changes: AccessChanges, mounted: () => boolean, checkpoint: (base: AccessSnapshot) => void,
  progress: (editor: DiscoveryEditor) => void, reset: () => void) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [decision, setDecision] = useState<AccessConfirmation>();
  const lock = useRef(false);
  async function save(answer?: AccessConfirmation) {
    if (lock.current) return;
    lock.current = true;
    setDecision(undefined);
    setSaving(true);
    setError("");
    try {
      const { draft, base } = changes;
      if (!answer && needsConfirmation(changes)) {
        const pending = base.mode === "apply" && draft.mode !== "apply" ? await pendingApplications(session) : undefined;
        if (mounted()) setDecision({ pending });
        return;
      }
      await saveAccess(session, changes, answer ?? {}, checkpoint, progress);
      if (mounted()) reset();
    } catch (reason) {
      if (mounted()) setError(t(reason instanceof DOMException ? "RW4lJz" : reason instanceof DiscordAPIError ? "iLdiqY" : "aTVNes"));
    } finally {
      lock.current = false;
      if (mounted()) setSaving(false);
    }
  }
  return { error, saving, save, decision, cancel: () => setDecision(undefined), clear: () => setError("") };
}

interface PanelProps extends ServerEditorProps { initial: AccessSnapshot; session: AccessSession; mounted: () => boolean; reset: () => void }

function AccessPanel({ guild, session, initial, section, busy, onState, navigate, mounted, reset }: PanelProps) {
  const user = useCurrentUser();
  const canReview = useCanReviewApplications(guild.id);
  const [base, setBase] = useState(initial);
  const [draft, setDraft] = useState(() => accessDraft(initial,
    section === "access-discoverable" && guild.features.includes("COMMUNITY") && can(Permissions.ADMINISTRATOR, guild) ? "discovery" : initial.mode, t("83ZsRS")));
  const [switchTo, setSwitchTo] = useState<JoinMode>();
  const [reading, setReading] = useState(false);
  const extra = useExtras(session, draft.mode, base.mode === "apply", draft.mode === "apply" && canReview);
  const { profile, discovery, recruitment, visibility } = extra;
  const changes = { base, draft, discovery: discovery ?? undefined, recruitment };
  const submit = useSubmit(session, changes, mounted, setBase, extra.setDiscovery, reset);
  const applying = draft.mode === "apply", listing = draft.mode === "discovery", publishing = listing && base.mode !== "discovery";
  const changed = !!formChange(base, draft, t("9suSIA")) || !!recruitment || !!discovery && discoveryChanged(discovery);
  const dirty = discovery !== null && (changed || draft.mode !== base.mode || draft.restricted !== base.restricted);
  const working = submit.saving || reading;
  useLayoutEffect(() => { onState({ dirty, busy: working }); }, [onState, dirty, working]);
  const enforced = useEnforcedAge(guild);
  const review = canReview ? () => navigate("applications") : undefined;
  const blocked = working || busy;
  const invalid = applying ? !draft.questions.some((field) => field.field_type !== "TERMS") && t("HGVrI3")
    : draft.requireTerms && !cleanEntries(draft.rules).length && t("TCHkcd");
  const loading = applying && !profile && !extra.failed || listing && discovery === undefined;
  const unavailable = listing && discovery == null || !applying && base.mode === "apply" && !canReview;
  const validation = listing && discovery === null ? t(base.mode === "discovery" ? "Qgaw3d" : "TEXwRt") : unavailable ? t("RW4lJz") : invalid;
  function switchMode(mode: JoinMode) {
    extra.clear();
    submit.clear();
    setDraft(accessDraft(base, mode, t("83ZsRS")));
  }
  function pick(mode: JoinMode) {
    const original = accessDraft(base, draft.mode, t("83ZsRS"));
    if (draft.restricted !== original.restricted || draft.requireTerms !== original.requireTerms || !sameList(draft.rules, original.rules) ||
      !sameFields(draft.questions, original.questions) || recruitment || discovery && discoveryChanged(discovery)) setSwitchTo(mode);
    else switchMode(mode);
  }
  return <div className="serverAccess">
    <fieldset disabled={blocked} inert={blocked} className="serverAccessSections">
      <Heading variant="heading-lg/semibold">{t("YJlvBM")}</Heading>
      <JoinOptions guild={guild} mode={draft.mode} pick={pick} />
      {(user?.nsfw_allowed !== false || enforced) && <ToggleSetting title={t("N9xEJF")} value={draft.restricted} disabled={listing || enforcedAgeRestriction(guild)}
        onChange={(restricted) => setDraft({ ...draft, restricted })} subtitle={tx("iyQQ62", {
          helpArticleLink: "https://support.discord.com/hc/articles/1500005292701", $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
        })} />}
      {enforced && <EnforcedAgeNotice />}
      {extra.failed && <LoadError retry={extra.retry} />}
      {!extra.failed && loading && <Spinner />}
      {listing && discovery === null && <DiscoveryPanel guild={guild} onSafety={() => navigate("safety")} />}
      {applying && <>
          <section><Heading variant="heading-sm/semibold">{t("AHJddL")}</Heading><Text color="text-subtle" variant="body-sm/medium" className="serverAccessIntro">{t("Z7TCtd")}</Text>
            <AccessPreview guild={guild} fields={draft.questions} applying />
            <AccessQuestions fields={draft.questions} disabled={blocked} pending={extra.pending} review={review} change={(questions) => setDraft({ ...draft, questions })} />
          </section>
          {profile && <Recruitment profile={profile} checked={visibility === 3} navigate={navigate} change={(value) => extra.setVisibility(value ? 3 : 1)} />}
      </>}
      {listing && discovery && <AccessDiscovery guild={guild} editor={discovery} required={publishing} reading={setReading}
        change={(patch) => extra.setDiscovery({ ...discovery, draft: { ...discovery.draft, ...patch } })} />}
      {!applying && (!listing || discovery) && <ServerRules guild={guild} draft={draft} change={setDraft} />}
    </fieldset>
    <SaveBar open={dirty || !!submit.error || discovery === null} error={submit.error || !loading && validation} message={publishing ? t("V2G2Yr") : undefined}
      saveText={publishing ? t("qjtt/p") : undefined} submitting={submit.saving} locked={blocked} onReset={reset}
      disabled={blocked || loading || extra.failed && (!applying || !!recruitment) || !dirty || !!validation || !!discovery && !validListing(discovery, publishing)}
      onSave={discovery === null ? undefined : () => void submit.save()} />
    {switchTo && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} onConfirm={() => switchMode(switchTo)} onClose={() => setSwitchTo(undefined)}>{t("DRi46S")}</ConfirmModal>}
    {submit.decision && <Transition changes={changes} decision={submit.decision} review={review} close={submit.cancel} confirm={(decision) => void submit.save(decision)} />}
  </div>;
}

function LoadError({ retry }: { retry: () => void }) {
  return <div className="serverAccessFields"><Text role="alert" color="text-feedback-critical">{t("4sILBU")}</Text>
    <Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>;
}

export default function ServerAccess(props: ServerEditorProps) {
  const { guild: { id }, onState } = props;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ initial: AccessSnapshot; session: AccessSession; mounted: () => boolean } | null>();
  const reset = () => { setLoaded(undefined); setAttempt((n) => n + 1); };
  useLayoutEffect(() => {
    let live = true;
    const mounted = () => live;
    onState({ dirty: false, busy: false });
    async function read() {
      const session = accessSession(id, mounted);
      const initial = await loadAccess(session);
      if (live) setLoaded({ initial, session, mounted });
    }
    void read().catch(() => { if (live) setLoaded(null); });
    return () => { live = false; };
  }, [id, attempt, onState]);
  if (loaded === null) return <LoadError retry={reset} />;
  return loaded?.initial.id === id ? <AccessPanel {...props} {...loaded} section={attempt ? "access" : props.section} reset={reset} /> : <Spinner />;
}
