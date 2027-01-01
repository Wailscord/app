import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Text, TextButton } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import {
  getDMChannelId, isBlocked, isChannelMuted, setting, useChannel, useChannelStore, useCurrentUser, useIsIgnored,
  useMember, useMessage, useRelationship, useUser, useUserGuildSettingsStore, useUserSetting,
} from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { useFamilyCenter } from "@/stores/familyCenter";
import { displayName } from "@/utils";
import { openSettings } from "@/views/settings/store";
import { applyReportAction, reportActionAccess, reportActions, reportSettingsLocked, type ReportAction, type ReportFollowUpScope } from "./reportFollowUpActions";
import "./reportFollowUps.css";

interface RowProps {
  title: string;
  description: string;
  buttonText: string;
  onClick: () => void;
  disabled?: boolean;
  pending?: boolean;
  danger?: boolean;
  error?: string;
}

export function ReportFollowUpRow({ title, description, buttonText, onClick, disabled, pending, danger, error }: RowProps) {
  const id = useId();
  return <div className="messageReportFollowUpRow">
    <div className="messageReportFollowUpCopy" id={id}>
      <Text variant="body-md/semibold" color="text-strong">{title}</Text>
      <Text variant="body-xs/medium" color="text-subtle">{description}</Text>
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
    <Button size="small" variant={danger ? "danger" : "secondary"} disabled={disabled || pending} submitting={pending}
      aria-describedby={id} onClick={onClick}>{buttonText}</Button>
  </div>;
}

const settingsLabels = {
  spam: ["vJOqMB", "43UEUh"],
  explicit: ["Gtck/t", "jcRSp6"],
  gore: ["RVX1zT", "aqlmp8"],
} as const;
const successLabels = { ignore: "+joqrP", block: "XXPrIs", mute: "X4NtYb" } as const;

type FollowUpProps = ReportFollowUpScope & { guardian?: ReactNode; onClose?: () => void };

function useFollowUpActions(scope: FollowUpProps, username: string) {
  const [status, setStatus] = useState<Partial<Record<ReportAction, "pending" | "done" | "failed">>>({});
  const running = useRef(false);
  const busy = Object.values(status).includes("pending");
  function active() {
    try { scope.assertCurrent(); return true; }
    catch { return false; }
  }
  async function act(action: ReportAction) {
    if (busy || running.current || status[action] === "done" || !active()) return;
    running.current = true;
    setStatus({ ...status, [action]: "pending" });
    try {
      await applyReportAction(scope, action);
    } catch {
      if (active()) setStatus({ ...status, [action]: "failed" });
      return;
    } finally { running.current = false; }
    if (!active()) return;
    setStatus({ ...status, [action]: "done" });
    if (action === "ignore" || action === "block" || action === "mute") {
      showToast(t(successLabels[action], { username }), { kind: "success" });
    }
  }
  function goToSettings() {
    if (busy || running.current || !active()) return;
    openSettings("messaging-permissions");
    scope.onClose?.();
  }
  return { status, busy, act, goToSettings };
}

export function ReportFollowUps(props: FollowUpProps) {
  const { message, elements, guardian } = props;
  const userId = message.author.id;
  const channel = useChannel(message.channel_id);
  const current = useMessage(message.channel_id, message.id);
  const [cachedOnOpen] = useState(current != null);
  const user = useUser(userId) ?? message.author;
  const member = useMember(channel?.guild_id, userId);
  const relationship = useRelationship(userId);
  const username = displayName(user, member ?? message.member, relationship);
  const ignored = useIsIgnored(userId);
  const { status, busy, act, goToSettings } = useFollowUpActions({ ...props, cachedOnOpen }, username);
  useCurrentUser();
  useFamilyCenter(reportSettingsLocked);
  useDataRestrictions((s) => s.teenDefaults);
  useUserSetting(() => setting("textAndImages"));
  useChannelStore(() => elements.some(({ type }) => type === "mute_users") ? getDMChannelId(userId) : undefined);
  const access = useAccess(() => reportActionAccess(props));
  const offers = reportActions(props, access);
  const muted = useUserGuildSettingsStore(() => !!offers?.mute && isChannelMuted(null, offers.mute));
  if (!offers) return null;

  const blocked = isBlocked(userId) || status.block === "done";
  const share = offers.share && guardian;
  const protection = offers.settings?.kind ?? (["spam", "explicit", "gore"] as const).find((key) => status[key] === "pending" || status[key] === "done");
  function row(action: ReportAction, title: string, description: string, button: string, doneButton: string, alreadyDone = false) {
    const pending = status[action] === "pending";
    const done = status[action] === "done" || alreadyDone && !pending;
    return <ReportFollowUpRow title={title} description={description} buttonText={done ? doneButton : button}
      danger={action === "delete" || action === "block"} disabled={busy || done} pending={pending}
      error={status[action] === "failed" && !done ? t("zBpoc7") : undefined} onClick={() => void act(action)} />;
  }
  return <>
    {(offers.ignore || share || offers.block || offers.mute || offers.delete) && <section className="messageReportFollowUps">
      <Text tag="h3" variant="body-sm/semibold">{t("k+QA9N")}</Text>
      <div className="messageReportFollowUpRows">
        {offers.ignore && row("ignore", t("U3yyFs", { username }), t("naWE6W"), t("ICYEfY"), t("nDdxOG"), ignored || blocked)}
        {share}
        {offers.block && row("block", t("Q1o/f3", { username }), t("G08MKu"), t("l+7PZY"), t("ot2tSp"), blocked)}
        {offers.mute && row("mute", t("TRp5wR", { username }), t("yM/+AJ"), t("HITUcR"), t("E8x4Nj"), muted)}
        {offers.delete && row("delete", t("c9BHL9"), t("dK8S0w"), t("ch2xbt"), t("f3pnLL"), cachedOnOpen && !current)}
      </div>
    </section>}
    {protection && <section className="messageReportFollowUps messageReportRecommendedSettings">
      <Text tag="h3" variant="body-sm/semibold">{t("1yxTIJ")}</Text>
      <div className="messageReportFollowUpRows">
        {row(protection, t(settingsLabels[protection][0]), t(settingsLabels[protection][1]), t("A8t4Nf"), t("h+WsPb"))}
      </div>
      <TextButton disabled={busy} onClick={goToSettings}>{t("olebGx")}</TextButton>
    </section>}
  </>;
}
