import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, Spinner, Text, useEscapeLayer } from "@/components/common";
import { t, tx } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { ArrowSmallLeftIcon, ArrowSmallRightIcon } from "@/icons";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import {
  canManageOnboarding, loadOnboardingEditor, onboardingEditorSession, saveOnboardingEditor, topReadChannels, updateOnboarding, type OnboardingDraft,
} from "@/stores/actions/serverOnboarding";
import { useOnboardingConnectionsEnabled } from "@/stores/actions/serverOnboardingConnections";
import { GuideSaveError, guideReady, guideStarted, saveGuideDraft, setGuideEnabled, type GuideDraft } from "@/stores/actions/serverOnboardingGuide";
import { promptPatch, type PromptDraft } from "@/stores/actions/serverOnboardingPrompts";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { openAlert } from "@/views/menus/alert";
import type { SafetyPage } from "./SafetySetup";
import type { ServerEditorProps } from "./ServerEditor";
import ServerOnboardingConnections from "./ServerOnboardingConnections";
import ServerOnboardingGuide from "./ServerOnboardingGuide";
import { OnboardingLanding, OnboardingOverview, Progress, StepEducation, steps, type EditorPage } from "./ServerOnboardingOverview";
import ServerOnboardingPreview from "./ServerOnboardingPreview";
import ServerOnboardingPrompts from "./ServerOnboardingPrompts";
import ServerSafety from "./ServerSafety";
import "./serverOnboarding.css";

type Props = ServerEditorProps & { close(): void; onStep(step: number): void };
type Loaded = { initial: OnboardingDraft; session: PrivatePanelSession };

export default function ServerOnboarding(props: Props) {
  const id = props.guild.id;
  const connected = useLurkingStore((state) => state.connected);
  const allowed = useAccess(() => canManageOnboarding(id));
  const [loaded, setLoaded] = useState<Loaded | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!allowed || !connected) { setLoaded(undefined); return; }
    let mounted = true;
    const session = onboardingEditorSession(id, () => mounted);
    void loadOnboardingEditor(id, session).then((initial) => {
      if (mounted) setLoaded({ initial, session });
    }, () => { if (mounted) setLoaded(null); });
    return () => { mounted = false; };
  }, [id, allowed, connected, attempt]);
  if (!allowed || !connected) return <Text role="alert">{t("RW4lJz")}</Text>;
  if (loaded === null) return <div className="guildSettingsRow"><Text role="alert">{t("PD09Sl")}</Text>
    <Button size="small" onClick={() => { setLoaded(undefined); retry(attempt + 1); }}>{t("w3ND8L")}</Button></div>;
  if (!loaded) return <Spinner />;
  return <Editor {...props} {...loaded} />;
}

function useDraft({ guild, initial, session, onState, busy: outside }: Props & Loaded) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const busy = outside || working;
  const mounted = useRef(false);
  const pending = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  let dirty = draft.guide !== saved.guide || draft.connections !== saved.connections;
  let invalid = "";
  if (saved.prompts !== draft.prompts || saved.default_channel_ids !== draft.default_channel_ids) {
    try {
      const patch = promptPatch(guild, saved, draft);
      dirty ||= !!(patch.prompts || patch.default_channel_ids);
    } catch (reason) { dirty = true; invalid = reason instanceof Error ? reason.message : t("DhYsPL"); }
  }
  useLayoutEffect(() => { onState({ dirty, busy: working }); }, [onState, dirty, working]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  function change(patch: Partial<OnboardingDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setError("");
  }
  function accept(patch: Partial<OnboardingDraft>) {
    setSaved((current) => ({ ...current, ...patch }));
    change(patch);
  }
  function reset() { setError(""); setDraft(saved); }
  async function run(action: () => Promise<void>) {
    if (pending.current || busy) return;
    pending.current = true;
    setWorking(true);
    setError("");
    try {
      session.assertCurrent();
      await action();
    } catch (reason) {
      if (!mounted.current) return;
      setError(t("iLdiqY"));
      if (reason instanceof GuideSaveError) openAlert({ title: t("6nCZyG"), body: tx("dYCPD2", {
        errorMessage: reason.message, $p: (children, key) => <p key={key}>{children}</p>,
      }) });
    }
    finally { pending.current = false; if (mounted.current) setWorking(false); }
  }
  function save() {
    return saveOnboardingEditor(session, saved, draft, accept);
  }
  function changeMode(mode: number) {
    void run(async () => { await updateOnboarding(guild.id, session, { mode }); accept({ mode }); });
  }
  async function toggleGuide() {
    const guide = setGuideEnabled(saved.guide, !saved.guide.enabled);
    if (guide !== saved.guide) accept({ guide: await saveGuideDraft(guild, guide, session) });
  }
  return { saved, draft, working, error, setError, busy, dirty, invalid, mounted, pending, accept, change, reset, run, save, changeMode, toggleGuide };
}

function useWizard({ guild, initial, session, section }: Props & Loaded, state: ReturnType<typeof useDraft>) {
  const { dirty, invalid, mounted, pending, setError, run, save, accept, saved, draft, toggleGuide } = state;
  const [page, setPage] = useState<EditorPage>(section === "onboarding-guide" ? "guide" : "landing");
  const [safety, setSafety] = useState<SafetyPage>("safety");
  const [activated, setActivated] = useState(false);
  const [preview, showPreview] = useState<"confirm" | "active">();
  const [dismissed, dismiss] = useState(() => new Set<EditorPage>());
  const [top, setTop] = useState<string[]>();
  const completed = activated || guild.features.includes("GUILD_ONBOARDING_EVER_ENABLED") || initial.enabled;
  const wizard = !completed && page !== "landing";
  const education = wizard && !dismissed.has(page) && (page === "safety" || page === "channels" || page === "questions" || page === "guide") ? page : null;
  const index = steps.findIndex((key) => key === page);
  const step = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const target = step.current?.querySelector<HTMLElement>(education ? ".obEducation button" : ".obPage");
    target?.focus({ preventScroll: true });
    step.current?.closest(".guildSettingsContent")?.scrollTo({ top: 0 });
  }, [page, safety, education]);
  useEffect(() => {
    if (page !== "channels" || saved.enabled || top) return;
    let current = true;
    void topReadChannels(guild.id, session).then((ids) => { if (current) setTop(ids); }, () => { if (current) setTop([]); });
    return () => { current = false; };
  }, [page, guild.id, session, saved.enabled, top]);
  const configured = page === "safety" || (page === "channels" ? !!draft.default_channel_ids.length : page === "questions" ?
    !!(draft.prompts.length || draft.connections.length) : page === "guide" && guideStarted(draft.guide));
  function move(destination: EditorPage) {
    if (dirty && !wizard || invalid || pending.current || destination === page) return;
    function go() { setError(""); setSafety("safety"); setPage(destination); }
    if (!dirty) go();
    else void run(async () => { await save(); if (mounted.current) go(); });
  }
  function openPreview() {
    if (!invalid) showPreview(dirty ? "confirm" : "active");
  }
  async function toggle() {
    const enabled = !saved.enabled;
    await updateOnboarding(guild.id, session, { enabled });
    accept({ enabled });
    if (enabled && !completed) {
      setActivated(true);
      setPage("landing");
      if (!saved.guide.enabled && guideReady(saved.guide)) await toggleGuide();
    }
  }
  function dismissEducation() {
    dismiss(new Set(dismissed).add(page));
  }
  return { page, safety, setSafety, preview, showPreview, top, completed, wizard, education, index, step, configured,
    move, openPreview, toggle, dismissEducation };
}

function Editor(props: Props & Loaded) {
  const { guild, session, close, onRule, onStep } = props;
  const state = useDraft(props);
  const { saved, draft, working, error, setError, busy, dirty, invalid, change, reset, run, save, changeMode, toggleGuide } = state;
  const { page, safety, setSafety, preview, showPreview, top, completed, wizard, education, index, step, configured,
    move, openPreview, toggle, dismissEducation } = useWizard(props, state);
  useEffect(() => { onStep(index); }, [onStep, index]);
  const connections = useOnboardingConnectionsEnabled(guild.id);
  const connectionPanel = connections && <ServerOnboardingConnections guild={guild} session={session} value={draft.connections}
    change={(connections) => change({ connections })} busy={busy} wizard={wizard} />;
  const previous = wizard ? steps[index - 1] ?? "landing" : "landing";
  useEscapeLayer(() => move(previous), usePhone() && page !== "landing" && !(completed && dirty));
  const back = <Button size="small" variant="secondary" disabled={busy || !!education || !!invalid || completed && dirty}
    icon={ArrowSmallLeftIcon} onClick={() => move(previous)}>{t("13/7kX")}</Button>;
  const notice = wizard && (page !== "safety" || safety === "safety");
  return <div ref={step} className="serverOnboarding" aria-busy={working}>
    <div className="obPage" tabIndex={-1} inert={!!education}>
      {wizard && <Progress page={page} disabled={busy || !!invalid} advanced={draft.mode === 1} select={move} />}
      {completed && page !== "landing" && back}
      {page === "landing" && !completed && <OnboardingLanding start={() => move("safety")} />}
      {(page === "landing" && completed || page === "review") && <OnboardingOverview guild={guild} value={saved} completed={completed}
        connections={connections} busy={busy} edit={move} toggle={() => void run(toggle)} toggleGuide={() => void run(toggleGuide)}
        changeMode={changeMode} preview={openPreview} />}
      {page === "safety" && <ServerSafety guild={guild} page={safety} navigate={setSafety} busy={busy} onRule={onRule} />}
      {(page === "channels" || page === "questions") && <ServerOnboardingPrompts guild={guild} page={page} session={session}
        value={draft} change={(next: PromptDraft) => change({ prompts: next.prompts, default_channel_ids: next.default_channel_ids })}
        busy={busy} changeMode={changeMode} preview={openPreview} wizard={wizard} topReadChannelIds={top}>
        {wizard && page === "questions" && connectionPanel}
      </ServerOnboardingPrompts>}
      {page === "connections" && connectionPanel}
      {page === "guide" && <ServerOnboardingGuide guild={guild} value={draft.guide} busy={busy} preview={openPreview} wizard={wizard}
        change={(guide: GuideDraft) => change({ guide })} />}
    </div>
    {(notice || dirty || error) && <div className="serverEditorNotice obEditorNotice">
      {education && <StepEducation page={education} dismiss={dismissEducation} />}
      <div className="obFooter">
        {notice && back}
        {error || invalid ? <Text color="text-feedback-critical" role="alert">{error || invalid}</Text>
          : !notice && dirty && <Text role="status">{t("GP7JLE")}</Text>}
        {dirty && (!wizard || invalid || error) && <Button size="small" variant="secondary" disabled={busy} onClick={reset}>{t("Rtib2H")}</Button>}
        {notice && index < steps.length - 1 && <Button size="small" disabled={!!education || busy || !!invalid} variant={configured ? "brand" : "secondary"}
          icon={ArrowSmallRightIcon} iconPosition="end" onClick={() => move(steps[index + 1])}>{t(configured ? "PDTjLN" : "5Wxrcd")}</Button>}
        {!wizard && dirty && <Button size="small" disabled={busy || !!invalid} submitting={working} onClick={() => void run(save)}>{t("R3BPH+")}</Button>}
        {!dirty && error && <Button variant="secondary" size="small" onClick={() => setError("")}>{t("cpT0Cq")}</Button>}
      </div>
    </div>}
    {preview === "confirm" && <ConfirmModal title={t("6gsjdM")} confirmText={t("R3BPH+")} cancelText={t("ETE/oC")}
      onClose={() => showPreview(undefined)} onConfirm={() => void run(async () => { await save(); showPreview("active"); })}>
      {t("GP7JLE")}
    </ConfirmModal>}
    {preview === "active" && <ServerOnboardingPreview guild={guild} value={saved} session={session} close={() => showPreview(undefined)} done={close} />}
  </div>;
}
