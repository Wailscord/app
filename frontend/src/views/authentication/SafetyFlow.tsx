import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, ConfirmModal, Heading, Spinner, Text, useFocusLock } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { CheckmarkLargeBoldIcon, LinkExternalSmallIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { AppService, errorText } from "@/platform/native";
import { completeSafetyTask, fetchSafetyTask, type SafetyTask } from "@/stores/actions/safetyFlow";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { GuardianStep } from "./GuardianStep";
import "./safetyFlow.css";

const titles: Partial<Record<number, MessageKey>> = { [-1]: "SzfxQ3", 3: "HC4IiR", 9: "dSkE/A", 10: "dMMSA0", 11: "Z87TFb" };
const revokedType = 11;
const revocationGuide = "https://support.discord.com/hc/articles/42855178312087";

function Steps({ task, logOut }: { task: SafetyTask; logOut: TagHandler }) {
  const { tasks } = task.flow_context;
  const current = tasks.findIndex((step) => step.task_type === task.task_type);
  return <aside className="safetyFlowSteps">
    <div>
      <Text tag="h2" variant="display-md" color="text-strong">{t("/OpRAP")}</Text>
      {task.task_type !== revokedType && <ol>{tasks.map(({ task_type: type }, index) => <li key={type} data-done={index < current || undefined} aria-current={index === current ? "step" : undefined}>
        <span className="safetyFlowNumber">{index < current ? <CheckmarkLargeBoldIcon size="sm" /> : <Text tag="span" variant="heading-sm/semibold" color="text-brand">{index + 1}</Text>}</span>
        <Text variant="body-md/semibold" color="text-strong">{titles[type] && t(titles[type])}</Text>
      </li>)}</ol>}
    </div>
    <Text variant="body-md/normal" color="text-subtle">{tx("0DHxym", { $link: logOut })}</Text>
  </aside>;
}

function Step({ title, action, children }: { title: string; action: ReactNode; children?: ReactNode }) {
  return <section className="safetyFlowStep">
    <Heading variant="heading-lg/semibold">{title}</Heading>
    <div className="safetyFlowText">{children}</div>
    <footer>{action}</footer>
  </section>;
}

interface TaskProps { task: SafetyTask; busy: boolean; submit(): Promise<void> }

function TaskStep({ task, busy, submit }: TaskProps) {
  const [verifying, setVerifying] = useState(false);
  switch (task.ui_component?.component.type) {
    case "age_verification": return <>
      <Step title={t("dSkE/A")} action={<Button disabled={busy} onClick={() => setVerifying(true)}>{t("PDTjLN")}</Button>} />
      {verifying && <AgeVerification onClose={() => setVerifying(false)} onComplete={submit} />}
    </>;
    case "app_store_parental_revocation": return <Step title={t("Z87TFb")}
      action={<Button fullWidth icon={LinkExternalSmallIcon} disabled={busy} onClick={() => openContentLink(revocationGuide)}>{t("6FXIU6")}</Button>}>
      <Text color="text-subtle">{t("1YhkP1")}</Text>
      <div><Text color="text-strong">{t("z1L5Wt")}</Text><Text color="text-subtle">{t("BaI6L4")}</Text></div>
    </Step>;
    default: return <Step title={t("v52itt")} action={<Button submitting={busy} onClick={() => void submit().then(() => location.reload(), () => undefined)}>{t("GDsHl+")}</Button>}>
      <Text color="text-muted">{t("5am8D3")}</Text>
    </Step>;
  }
}

function useSafetyTask() {
  const [task, setTask] = useState<SafetyTask | null>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const load = useCallback(async () => {
    setFailed(false);
    setTask(undefined);
    try {
      const next = await fetchSafetyTask();
      if (live.current) setTask(next);
    } catch {
      if (!live.current) return;
      setFailed(true);
      showToast(t("/f++3g"), { kind: "error" });
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    return () => { live.current = false; };
  }, [load]);
  async function submit() {
    if (!task || busy) return;
    setBusy(true);
    try { await completeSafetyTask(task); }
    catch (error) {
      showToast(t("+QRSxc"), { kind: "error" });
      throw error;
    } finally { if (live.current) setBusy(false); }
    void load();
  }
  return { task, failed, busy, load, submit };
}

export function SafetyFlow({ userId }: { userId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const user = useCurrentUser();
  const { task, failed, busy, load, submit } = useSafetyTask();
  const [leaving, setLeaving] = useState(false);
  useFocusLock(ref);
  if (task === null || !user) return null;
  const logOut: TagHandler = (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => setLeaving(true)}>{children}</button>;
  const guardian = task?.ui_component?.component.type === "parental_consent_connection";
  return <>
    <div ref={ref} className="requiredVerification safetyFlow" style={{ backgroundImage: `url(${assetURL("d8680b1c1576ecc8.svg")})` }} role="dialog" aria-modal aria-label={t("/OpRAP")} tabIndex={-1}>
      {failed ? <div className="safetyFlowCard safetyFlowFailed" role="alert">
        <Heading variant="heading-xl/semibold">{t("c6kn6F")}</Heading>
        <Text color="text-muted">{t("ZUEGFn")}</Text>
        <div><Button variant="secondary" fullWidth onClick={() => setLeaving(true)}>{t("2jxGer")}</Button>
          <Button fullWidth onClick={() => void load()}>{t("7NqTJn")}</Button></div>
      </div> : !task ? <Spinner type="spinningCircle" aria-label={t("ZTNur7")} />
        : guardian ? <GuardianStep key={task.task_id} user={user} task={task} busy={busy} submit={submit} logOut={logOut} />
          : <div className="safetyFlowCard"><Steps task={task} logOut={logOut} /><TaskStep key={task.task_id} task={task} busy={busy} submit={submit} /></div>}
    </div>
    {leaving && <ConfirmModal title={t("2jxGer")} subtitle={t("SUnWBB")} confirmText={t("2jxGer")} cancelText={t("ETE/oC")} onClose={() => setLeaving(false)}
      onConfirm={() => AppService.logout(userId).catch((error) => showToast(errorText(error), { kind: "error" }))} />}
  </>;
}
