import { useEffect, useId, useState, type ReactNode } from "react";
import type { User } from "@/discord/types";
import { Anchor, Button, Checkbox, cx, Heading, Modal, RadioGroup, Select, Text, TextArea } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { resolveFlag } from "@/stores/actions/modReports";
import { timeoutMember } from "@/stores/actions/people";
import { isArchivedThread, isModeratorReportChannel, useChannel } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { getMember, useMember } from "@/stores/member";
import { displayName, userName } from "@/utils/names";
import { canModerateMember, moderateMember, moderationChoices, type ModerationName as Kind } from "@/views/composer/autocomplete/moderationCommands";
import { ConjureRemoval } from "@/views/guilds/ConjureRemoval";
import { useNow } from "@/views/quests/QuestParts";
import { openPeopleModal } from "./modalHost";
import "./moderation.css";

const timeoutHelp = "https://support.discord.com/hc/articles/4413305239191";
const helpLink = (children: ReactNode, key: string) => <Anchor key={key} href={timeoutHelp}>{children}</Anchor>;

interface Props {
  guildId: string;
  user: User;
  report?: string;
  close: () => void;
}

function useFlag(report: string | undefined, secondary = false) {
  const post = useChannel(report);
  const [resolve, setResolve] = useState(false);
  const open = !!report && !!post && !isArchivedThread(post);
  return {
    isReport: !!post && isModeratorReportChannel(post),
    input: open && <Checkbox checked={resolve} onChange={setResolve} labelType={secondary ? "secondary" : "primary"}>{t(refreshed("8yIKem", "1q35pq"))}</Checkbox>,
    finish: () => { if (resolve && report) resolveFlag(report).catch((error: unknown) => console.warn("[moderation] Could not resolve the flag", error)); },
  };
}

const presetReasons: MessageKey[] = ["tamLhT", "UmxjMg", "EXY1d8"];
const HOUR = 3600;

export function BanFields({ report, form, error }: { report?: boolean; form: ReturnType<typeof useBanForm>; error?: string }) {
  const label = useId();
  const { preset, setPreset, custom, setCustom, seconds, setSeconds } = form;
  const options = [...presetReasons.map((key) => ({ value: t(key), label: t(key) })), { value: "other", label: t("BcZTKu") }];
  return <div className="moderationForm">
    <div>
      {error && <Text className="moderationError" role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
      <Text id={label} variant="body-md/medium" color="text-strong">{t(report ? "+KCLVp" : "w4Ivys")}{" "}<Text tag="span" aria-hidden variant="body-md/normal" color="text-feedback-critical">*</Text></Text>
      <RadioGroup options={options} value={preset} onChange={setPreset} aria-label={t(report ? "+KCLVp" : "w4Ivys")} />
      <div className={cx("moderationOther", preset !== "other" && "moderationHidden")}>
        <TextArea key={String(preset === "other")} autoFocus={preset === "other"} aria-labelledby={label} maxLength={512} rows={5} value={custom} onChange={setCustom} />
      </div>
    </div>
    <div>
      <Text variant="body-md/medium" color="text-strong">{t(report ? "ERSM8H" : "8l3W0y")}</Text>
      <Select aria-label={t(report ? "ERSM8H" : "8l3W0y")} value={String(seconds)} onChange={(value) => setSeconds(Number(value))}
        options={moderationChoices("ban").map(({ name, value }) => ({ label: name, value: String(value) }))} />
    </div>
  </div>;
}

export function useBanForm(initialSeconds: number) {
  const [preset, choose] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [seconds, setSeconds] = useState(initialSeconds);
  const setPreset = (value: string) => { choose(value); setCustom(""); };
  return { preset, setPreset, custom, setCustom, seconds, setSeconds, reason: custom || preset || undefined };
}

function useModeration(kind: Kind, { guildId, user, report, close }: Props, finish: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(seconds: number, reason: string | undefined) {
    setBusy(true);
    setError("");
    try {
      await moderateMember(guildId, kind, user.id, seconds, reason, report);
      finish();
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

function BanModal(props: Props) {
  const { guildId, user, report, close } = props;
  const member = useMember(guildId, user.id);
  const flag = useFlag(report);
  const form = useBanForm(report ? 0 : HOUR);
  const { busy, error, submit } = useModeration("ban", props, flag.finish);
  return <Modal title={t(report ? "WDR8Xd" : "jeKpok", { username: `@${displayName(user, member)}` })} subtitle={report && t("pQjhIK")} onClose={close}
    footerInput={flag.isReport && flag.input} footer={<>
      {!flag.isReport && <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>}
      <Button variant="danger" submitting={busy} onClick={() => void submit(form.seconds, form.reason)}>{t("5MBJ5M")}</Button>
    </>}>
    <BanFields report={!!report} form={form} error={error} />
  </Modal>;
}

function KickModal(props: Props) {
  const { user, report, close } = props;
  const flag = useFlag(report);
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useModeration("kick", props, flag.finish);
  return <Modal size={flag.isReport ? "medium" : "small"} title={t("1Ie87p", { user: user.username })} subtitle={t("/yH0UT", { user: `@${userName(user)}` })} onClose={close}
    footerInput={flag.isReport && flag.input} footer={<>
      {!flag.isReport && <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>}
      <Button variant="danger" size={flag.isReport ? "small" : "medium"} submitting={busy} onClick={() => void submit(0, reason)}>{t("3glT6Z")}</Button>
    </>}>
    <TextArea label={t(flag.isReport ? "hmKy8E" : "+2QEPt")} maxLength={512} rows={2} value={reason} onChange={setReason} error={error} />
  </Modal>;
}

export function TimeoutDuration({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  return <div className="moderationField">
    <Heading variant="heading-xs/semibold">{t("9XsExm")}</Heading>
    <div role="group" aria-label={t("9XsExm")} className="timeoutDurations">
      {moderationChoices("timeout").map(({ name, value: seconds }) => <button key={seconds} type="button" className="wc-focus-ring" aria-pressed={seconds === value}
        onClick={() => onChange(seconds)}><Text tag="span" variant="body-sm/semibold" color="currentColor">{name}</Text></button>)}
    </div>
  </div>;
}

export function TimeoutReason({ value, onChange }: { value: string; onChange: (reason: string) => void }) {
  return <div className="moderationField">
    <Heading variant="heading-xs/semibold">{t("ewHW15")}</Heading>
    <TextArea aria-label={t("ewHW15")} value={value} onChange={onChange} placeholder={t("GakiH1")} rows={4} maxLength={512} />
  </div>;
}

function TimeoutModal({ guildId, user, report, close }: Props) {
  const name = displayName(user, useMember(guildId, user.id));
  const flag = useFlag(report, true);
  const [seconds, setSeconds] = useState(60);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await moderateMember(guildId, "timeout", user.id, seconds, reason || undefined, report);
      flag.finish();
      showToast(t("O9C3Nt", { user: name }), { kind: "success" });
      close();
    } catch {
      showToast(t("epyCuh"), { kind: "error" });
      setBusy(false);
    }
  }
  return <Modal title={t("OhsOy0", { user: name })} subtitle={tx("Ns83GT", { helpdeskArticle: timeoutHelp, $link: helpLink })} onClose={close}
    footerInput={flag.input} footer={<>
      <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
      <Button submitting={busy} onClick={() => void submit()}>{t("MlPTIi")}</Button>
    </>}>
    <div className="moderationForm">
      <TimeoutDuration value={seconds} onChange={setSeconds} />
      <TimeoutReason value={reason} onChange={setReason} />
    </div>
  </Modal>;
}

export function Countdown({ deadline }: { deadline: number }) {
  const left = Math.max(1, Math.ceil((deadline - useNow(1000)) / 1000));
  const units: [number, MessageKey][] = [[Math.floor(left / 86400), "QJyuxY"], [Math.floor(left / 3600) % 24, "1LyF1h"], [Math.floor(left / 60) % 60, "n7dksO"], [left % 60, "6m/6nM"]];
  return <span className="timeoutCountdown">
    {units.slice(units[0][0] ? 0 : 1).map(([amount, unit]) => `${String(amount).padStart(2, "0")}${t(unit)}`).join(" ")}
  </span>;
}

function RemoveTimeoutModal({ guildId, user, close }: Omit<Props, "report">) {
  const until = Date.parse(useMember(guildId, user.id)?.communication_disabled_until ?? "") || 0;
  const active = until > useNow(1000);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!active && !busy) close(); }, [active, busy, close]);
  async function submit() {
    if (!canModerateMember(guildId, "timeout", user.id)) return close();
    setBusy(true);
    try {
      await timeoutMember(guildId, user.id, null);
      showToast(t("/Mmbfv"), { kind: "success" });
      close();
    } catch {
      showToast(t("epyCuh"), { kind: "error" });
      setBusy(false);
    }
  }
  return <Modal title={t("+ZD3ou")} subtitle={tx("t+abNU", { username: user.username, countdown: (_, key) => <Countdown key={key} deadline={until} /> })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void submit()}>{t("qXtNtS")}</Button>
  </>}>
    <Text variant="body-md/normal" color="interactive-text-default">{tx("KtENkK", { link: timeoutHelp, $link: helpLink })}</Text>
  </Modal>;
}

export async function quickTimeout(guildId: string, user: User) {
  try {
    await moderateMember(guildId, "timeout", user.id, 60);
    showToast(t("O9C3Nt", { user: displayName(user, getMember(guildId, user.id)) }), { kind: "success" });
  } catch {
    showToast(t("epyCuh"), { kind: "error" });
  }
}

const modals = { ban: BanModal, kick: KickModal, timeout: TimeoutModal };

export function openModerationModal(kind: Kind, guildId: string, user: User, report?: string) {
  const Content = modals[kind];
  openPeopleModal((close) => {
    const ordinary = <Content guildId={guildId} user={user} report={report} close={close} />;
    if (kind !== "kick" || !user.bot || report) return ordinary;
    const canKick = () => canModerateMember(guildId, kind, user.id);
    return <ConjureRemoval guildId={guildId} source={{ kind: "kick", botId: user.id, canKick }} close={close} removed={close}>
      {ordinary}
    </ConjureRemoval>;
  });
}

export function openRemoveTimeout(guildId: string, user: User) {
  if (getMember(guildId, user.id)?.communication_disabled_until == null) return;
  openPeopleModal((close) => <RemoveTimeoutModal guildId={guildId} user={user} close={close} />);
}
