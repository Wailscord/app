import { useEffect, useState } from "react";
import { Button, ContextMenu, Modal, Text, type MenuEntry } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigateToGuild } from "@/router";
import { isDeveloperMode, useCurrentUser, useGuild, useGuildStore, useMember, useUserSetting } from "@/stores";
import { isJoinedGuild } from "@/stores/guild";
import {
  acceptsApplications, acknowledgeApproval, changeApplication, refreshReapplication, useScreeningStore, type ApplicationGuild, type ApplicationStatus,
} from "@/stores/actions/memberScreening";
import { guildIconURL } from "@/utils/cdn";
import { copyText, openModal } from "@/views/menus/shared";
import { guildAcronym } from "./ordering";

interface ActionProps {
  guild: ApplicationGuild;
  userId: string;
  request: ApplicationStatus;
  close: () => void;
}

export function ApprovalNotice({ guildId }: { guildId: string }) {
  const user = useCurrentUser();
  const guild = useGuild(guildId);
  const unavailable = useGuildStore((s) => s.unavailable.has(guildId));
  const member = useMember(guildId, user?.id);
  const request = useScreeningStore((s) => s.requests.get(guildId));
  if (request?.state !== "APPROVED" || !guild || !isJoinedGuild(guildId) || unavailable || !member || member.pending) return null;
  const title = t("TMNpew", { guildName: guild.name });
  const icon = guildIconURL(guild, 128);
  const close = () => {
    void acknowledgeApproval(guildId, request).catch((error) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" }));
  };
  return <IllustratedModal title={title} subtitle={t("cLuoAc")} onClose={close} graphic={<div className="application-art" aria-hidden>
    <img alt="" src={proxied("https://cdn.discordapp.com/assets/content/97efcab305acfef6df77283013b078805c8f158502ab8be2c3261f6fe609e614.svg")} />
    <div className="application-server">{icon ? <img alt="" src={icon} /> : guildAcronym(guild.name)}</div>
  </div>} />;
}

export function useReapplication(guildId: string, request?: ApplicationStatus) {
  const code = useScreeningStore((s) => s.invites.get(guildId));
  const guild = useScreeningStore((s) => s.guilds.get(guildId));
  const [check, setCheck] = useState<{ request: ApplicationStatus; code?: string; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const refresh = request?.state === "REJECTED";
  useEffect(() => {
    if (!refresh) return;
    let active = true;
    void refreshReapplication(guildId, request).then(() => {
      if (active) setCheck({ request, code });
    }, (error) => {
      if (active) setCheck({ request, code, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { active = false; };
  }, [guildId, request, refresh, code, attempt]);
  const loading = refresh && (check?.request !== request || check?.code !== code);
  const error = refresh && !loading ? check?.error : undefined;
  return { loading, error, open: !loading && !error && acceptsApplications(guild), retry: () => { setCheck(undefined); setAttempt(attempt + 1); } };
}

export function RejectionReason({ reason }: { reason?: string }) {
  if (!reason) return null;
  return <Text variant="body-md/medium" className="application-reason"><span className="application-reasonLabel">{t("cf1psW")}</span><span>{reason}</span></Text>;
}

export function ApplicationDialog({ guild, userId, request, close, pendingMember, reopen }: ActionProps & {
  pendingMember?: boolean;
  reopen?: () => void;
}) {
  const [error, setError] = useState("");
  const busy = useScreeningStore((s) => s.busy.has(guild.id));
  const current = useScreeningStore((s) => s.requests.get(guild.id));
  const denied = pendingMember && request.state === "REJECTED";
  const discard = request.state === "STARTED";
  useEffect(() => {
    if (request !== current) close();
  }, [request, current, close]);

  async function confirm() {
    setError("");
    try {
      if (await changeApplication(guild.id, userId, request, denied ? "reapply" : "withdraw")) {
        close();
        if (denied) reopen?.();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  if (request !== current) return null;
  const title = denied ? t("P+/gzA", { guildName: guild.name }) : t(pendingMember ? "aIz1oV" : "y0CVes");
  const subtitle = pendingMember ? t("13tjTU") : discard ? t("fJwWVt") : tx("9ZezpN", { name: guild.name });
  return <Modal title={title} subtitle={denied ? undefined : subtitle} size={denied ? "medium" : "small"} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={denied ? () => void confirm() : close} submitting={denied && busy}>
      {t(denied ? "I1LYVk" : pendingMember ? "4gTnU0" : "oEAioF")}
    </Button>
    <Button variant={denied ? "danger" : "brand"} disabled={busy} onClick={denied ? close : () => void confirm()} submitting={!denied && busy}>
      {t(denied ? "BddRzS" : pendingMember ? "cY+Oob" : "p89ACt")}
    </Button>
  </>}>
    {denied && <RejectionReason reason={request.reason} />}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

export function ApplicationMenu({ guildId, close }: { guildId: string; close: () => void }) {
  const user = useCurrentUser();
  const request = useScreeningStore((s) => s.requests.get(guildId));
  const busy = useScreeningStore((s) => s.busy.has(guildId));
  const guild = useScreeningStore((s) => s.guilds.get(guildId));
  useGuild(guildId);
  const joined = isJoinedGuild(guildId);
  const reapply = useReapplication(guildId, request);
  const developer = useUserSetting(isDeveloperMode);
  useEffect(() => {
    if (!request || !user || !guild || joined) close();
  }, [request, user, guild, joined, close]);
  if (!request || !user || !guild || joined) return null;
  const items: MenuEntry[] = [];
  if (request.state === "REJECTED" && reapply.open) {
    items.push({ type: "item", id: "reapply", label: t("rpFCLs"), disabled: busy, action: () => {
      void changeApplication(guild.id, user.id, request, "reapply").then((reset) => {
        if (reset) navigateToGuild(guild.id);
      }, (error) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" }));
    } });
  }
  if (request.state !== "waiting" && request.state !== "APPROVED") {
    items.push({ type: "item", id: "withdraw", label: t(request.state === "STARTED" ? "OQFlFD" : "mqtdmQ"), color: "danger", disabled: busy,
      action: () => openModal((dismiss) => <ApplicationDialog guild={guild} userId={user.id} request={request} close={dismiss} />) });
  }
  if (developer) items.push({ type: "group", items: [{ type: "item", id: "copy-server-id", label: t("94lLD7"), action: () => copyText(guild.id) }] });
  return <ContextMenu items={items} onClose={close} aria-label={t("HpQykc")} />;
}
