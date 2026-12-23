import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Avatar, Button, Heading, Spinner, Text } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx, type TagHandler } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallLeftIcon, XSmallIcon } from "@/icons";
import { api } from "@/stores/actions/messages";
import type { GuardianRequest, SafetyTask } from "@/stores/actions/safetyFlow";
import { changeFamilyConnection, familyConnectionLimit, familyIsManaged, fetchFamilyLinkedUsers, onIncomingFamilyRequest, useFamilyCenter, type FamilyInvite } from "@/stores/familyCenter";
import { getUser } from "@/stores/user";
import { userAvatarURL } from "@/utils/cdn";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { FamilyInviteCard } from "@/views/familyCenter/FamilyInviteActions";
import { FAMILY_HELP } from "@/views/familyCenter/shared";
import { LinkStatus } from "@/views/familyCenter/types";

const inviteURL = (id: string, code: string) => `https://discord.com/feature/family-center/my-family/${id}/${encodeURIComponent(code)}`;

function sentAgo(created: string) {
  const when = Date.parse(created), minutes = Math.floor((Date.now() - when) / 60_000);
  if (minutes < 1) return t("M4NOO3");
  if (minutes < 60) return t("9nem85", { count: minutes });
  if (minutes < 1440) return t("sJjWRY", { count: Math.floor(minutes / 60) });
  if (minutes < 2880) return t("7SxW32");
  if (minutes < 10_080) return t("tVHevX", { count: Math.floor(minutes / 1440) });
  return t("q6jzya", { date: new Date(when).toLocaleDateString(getLocale(), { dateStyle: "long" }) });
}

function readInvite(task: SafetyTask, userId: string): FamilyInvite | null {
  const { link_code: code, link_code_expires_at: expires } = task.ui_component?.component ?? {};
  const expiresAt = typeof expires === "string" ? Date.parse(expires) : NaN;
  return typeof code === "string" && code && Number.isFinite(expiresAt) ? { url: inviteURL(userId, code), expiresAt } : null;
}

function useInvite(task: SafetyTask, userId: string) {
  const [invite, setInvite] = useState(() => readInvite(task, userId));
  const refresh = useEffectEvent(() => {
    api<{ link_code: string; expires_at: number }>("GET", "/family-center/@me/link-code").then(
      ({ link_code, expires_at }) => setInvite({ url: inviteURL(userId, link_code), expiresAt: expires_at }),
      () => showToast(t("Wu8BK2"), { kind: "error" }),
    );
  });
  useEffect(() => {
    const timer = setTimeout(() => refresh(), Math.max(0, (invite?.expiresAt ?? 0) - Date.now()));
    return () => clearTimeout(timer);
  }, [invite]);
  return { invite, refresh: () => setInvite(null) };
}

function useGuardianRequests(task: SafetyTask, userId: string) {
  const [requests, setRequests] = useState<ReadonlyMap<string, GuardianRequest>>(() => {
    const pending = task.ui_component?.component.pending_requests;
    return new Map(Array.isArray(pending) ? (pending as GuardianRequest[]).map((request) => [request.parent_id, request]) : []);
  });
  const { links, linksInitialized } = useFamilyCenter();
  useEffect(() => { if (!useFamilyCenter.getState().linksInitialized) fetchFamilyLinkedUsers().catch(() => undefined); }, []);
  const incoming = links.filter((link) => link.link_status === LinkStatus.Pending && link.requestor_id !== userId);
  const added = incoming.filter((link) => !requests.has(link.user_id));
  if (added.length) {
    const next = new Map(requests);
    for (const link of added) {
      const user = getUser(link.user_id);
      next.set(link.user_id, { parent_id: link.user_id, parent_username: user?.username ?? link.user_id, parent_avatar: user?.avatar ?? null, created_at: link.created_at });
    }
    setRequests(next);
  }
  return { requests: [...requests.values()], links, pending: linksInitialized ? incoming.length : requests.size };
}

function RequestRow({ request, status, full, busy, answer }: {
  request: GuardianRequest; status?: number; full: boolean; busy: boolean; answer(action: "accept" | "decline"): void;
}) {
  const user = getUser(request.parent_id);
  const username = user?.username ?? request.parent_username, name = user?.global_name ?? username;
  const label = { name: request.parent_username };
  return <li className="guardianRequest">
    <Avatar size={40} src={userAvatarURL(user ?? { id: request.parent_id, avatar: request.parent_avatar }, false, 40)} aria-label={username} />
    <div>
      <Text color="text-strong" lineClamp={1}>{name}</Text>
      {name !== username && <Text variant="body-sm/normal" lineClamp={1}>{username}</Text>}
      <Text variant="body-xs/normal" color="text-muted">{sentAgo(request.created_at)}</Text>
    </div>
    {status != null && status !== LinkStatus.Pending ? <Text variant="body-sm/normal" color="text-muted">{t(status === LinkStatus.Active ? "YQP5dE" : "2HvOvh")}</Text> : <>
      {!full && <button type="button" className="guardianAccept" aria-label={t("jc1Ip7", label)} disabled={busy} onClick={() => answer("accept")}><CheckmarkLargeIcon size="sm" /></button>}
      <button type="button" className="guardianDecline" aria-label={t("4GtllP", label)} disabled={busy} onClick={() => answer("decline")}><XSmallIcon size="sm" /></button>
    </>}
  </li>;
}

interface Props { user: CurrentUser; task: SafetyTask; busy: boolean; submit(): Promise<void>; logOut: TagHandler }

export function GuardianStep({ user, task, busy, submit, logOut }: Props) {
  const { requests, links, pending } = useGuardianRequests(task, user.id);
  const { invite, refresh } = useInvite(task, user.id);
  const [sharing, setSharing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [answering, setAnswering] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => onIncomingFamilyRequest(() => setSharing(false)), []);
  const connected = familyIsManaged();
  const full = links.filter((link) => link.link_status === LinkStatus.Active).length >= familyConnectionLimit();
  const showInvite = sharing || !requests.length;
  async function answer(id: string, action: "accept" | "decline") {
    setAnswering(true);
    try {
      if (!useFamilyCenter.getState().linksInitialized) await fetchFamilyLinkedUsers();
      const link = useFamilyCenter.getState().links.find((candidate) => candidate.user_id === id);
      if (!link) throw new Error("The guardian request is no longer available.");
      await changeFamilyConnection(link, action, () => mounted.current);
    } catch { if (mounted.current) showToast(t("Wu8BK2"), { kind: "error" }); }
    finally { if (mounted.current) setAnswering(false); }
  }
  const verify: TagHandler = (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => setVerifying(true)}>{children}</button>;
  return <section className="guardianStep" aria-labelledby="guardian-step">
    {sharing && <Button className="guardianBack" size="small" variant="secondary" icon={ChevronSmallLeftIcon} onClick={() => setSharing(false)}>{t("CLAQas")}</Button>}
    <Heading id="guardian-step" variant="heading-xl/semibold">{t("dMMSA0")}</Heading>
    <Text color="text-subtle">{tx(showInvite ? "6GaRTu" : "Ke+kz5", { pendingCount: pending, link: FAMILY_HELP })}</Text>
    {showInvite ? invite ? <FamilyInviteCard invite={invite} copy={async () => {
      await navigator.clipboard.writeText(invite.url);
      return true;
    }} /> : <Spinner /> : <>
      <ul className="guardianRequests">{requests.map((request) => <RequestRow key={request.parent_id} request={request} full={full} busy={answering}
        status={links.find((link) => link.user_id === request.parent_id)?.link_status} answer={(action) => void answer(request.parent_id, action)} />)}</ul>
      <div className="guardianActions">
        <Button fullWidth variant="secondary" onClick={() => { refresh(); setSharing(true); }}>{t("RD76/V")}</Button>
        <Button fullWidth disabled={!connected || busy} submitting={busy} onClick={() => void submit().catch(() => undefined)}>{t("OaHZUf")}</Button>
      </div>
    </>}
    <Text color="text-subtle">{tx("ifObbX", { $link: verify })}</Text>
    <Text color="text-subtle">{tx("0DHxym", { $link: logOut })}</Text>
    {verifying && <AgeVerification onClose={() => setVerifying(false)} />}
  </section>;
}
