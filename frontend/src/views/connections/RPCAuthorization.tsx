import { Button, Heading, Modal, Text } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { oauthRequest, type OAuthRequest } from "@/discord/oauthLink";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AppService, errorText, NativeEvents } from "@/platform/native";
import type { RPCAuthorization } from "@/platform/types";
import { loadApplication } from "@/stores/applications";
import { api } from "@/stores/actions/messages";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { applicationIconURL, assetURL } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { openOAuth } from "./openOAuth";
import "./oauthConsent.css";

function ReturnToBrowser({ application, close }: { application: Awaited<ReturnType<typeof loadApplication>>; close: () => void }) {
  const icon = application.icon ? applicationIconURL(application.id, application.icon) : assetURL("aa9bb230adf0286f.png");
  return <Modal aria-label={t("se5gLj")} onClose={close} footer={<Button onClick={close}>{t("31Bci5")}</Button>}>
    <div className="oauthReturn">
      <svg viewBox="0 0 86 86" role="img" aria-label={application.name}>
        <foreignObject width={86} height={86} mask="url(#svg-mask-squircle)"><img src={icon} width={86} height={86} alt="" /></foreignObject>
      </svg>
      <div className="oauthReturnCopy">
        <Heading variant="heading-xl/semibold">{tx("1Q+p1k", { appName: application.name })}</Heading>
        <Text color="text-muted">{t("Mr7x5U", { appName: application.name })}</Text>
      </div>
    </div>
  </Modal>;
}

function openError(message: "4LKmN5" | "/B7kXy") {
  openModal((close) => <Modal title={t("j2d6Km")} subtitle={t(message)} onClose={close}
    footer={<Button onClick={close}>{t(message === "4LKmN5" ? "cpT0Cq" : "31Bci5")}</Button>} />);
}

async function showOutcome(request: OAuthRequest, location: URL) {
  if (!request.grant.redirect_uri) return;
  if (location.searchParams.has("error")) return openError("/B7kXy");
  const application = await loadApplication(request.clientId);
  openModal((close) => <ReturnToBrowser application={application} close={close} />);
}

async function withInstallType(request: OAuthRequest): Promise<OAuthRequest> {
  if (request.integrationType != null) return request;
  const application = await api<DirectoryApplication>("GET", `/applications/${request.clientId}/public`).catch(() => undefined);
  return { ...request, integrationType: application?.integration_types_config?.[1] ? 1 : 0 };
}

async function review(row: RPCAuthorization, signal: AbortSignal) {
  const complete = (location = "") => AppService.completeRPCAuthorization(row.accountId, row.sessionId, row.id, location);
  const link = oauthRequest(row.search);
  if (!link) return complete();
  if (!row.answered) {
    openOAuth(link, link.guildId);
    return complete();
  }
  const request = await withInstallType(link);
  if (signal.aborted) return;
  const close = openOAuth(request, request.guildId, (location) => {
    signal.removeEventListener("abort", retire);
    void complete(location?.href).then(() => location && row.browser ? showOutcome(request, location) : undefined)
      .catch((error: unknown) => showToast(errorText(error), { kind: "error" }));
  });
  if (!close) return complete();
  function retire() {
    close?.();
    if (useUserStore.getState().currentUserId === row.accountId) openError("4LKmN5");
  }
  signal.addEventListener("abort", retire, { once: true });
}

const entitlementHelp = "https://support.discord.com/hc/articles/360016422832";
const openEntitlement = new Set<string>();
function openMissingEntitlement(applicationId: string, applicationName: string) {
  if (openEntitlement.has(applicationId)) return;
  openEntitlement.add(applicationId);
  openModal((close) => {
    const done = () => { openEntitlement.delete(applicationId); close(); };
    const text = applicationName ? tx("MM/7qx", { applicationName, supportArticleURL: entitlementHelp }) : tx("IfQUx+", { supportArticleURL: entitlementHelp });
    return <Modal title={applicationName ? t("N2mILu", { applicationName }) : t("nS8PUT")} subtitle={text} size="medium" onClose={done}
      footer={<Button autoFocus onClick={done}>{t("BddRzS")}</Button>} />;
  });
}

export function installRPCAuthorizations(): () => void {
  const open = new Map<string, AbortController>();
  let active = true, reading = false, queued = false;
  async function refresh() {
    if (!active) return;
    if (reading) { queued = true; return; }
    const { currentUserId: account } = useUserStore.getState(), { connected, sessionId } = useLurkingStore.getState();
    if (!account || !connected || !sessionId) return;
    reading = true;
    try {
      const rows = await AppService.rpcAuthorizations(account, sessionId);
      const live = new Set(rows.map((row) => row.id));
      for (const [id, controller] of open) if (!live.has(id)) { open.delete(id); controller.abort(); }
      for (const row of rows) {
        if (!active || open.has(row.id)) continue;
        const controller = new AbortController();
        open.set(row.id, controller);
        void review(row, controller.signal).catch((error: unknown) => showToast(errorText(error), { kind: "error" }));
      }
    } catch (error) { // myoo-ignore: swallowed-exception
      console.error("[rpc] reading authorizations failed", error);
    } finally {
      reading = false;
      if (queued) { queued = false; void refresh(); }
    }
  }
  const offNative = NativeEvents.onGameRPCConsent(() => { void refresh(); });
  const offEntitlement = NativeEvents.onMissingEntitlement(({ applicationId, name }) => openMissingEntitlement(applicationId, name));
  const offSession = useLurkingStore.subscribe((state, previous) => { if (state.sessionId !== previous.sessionId) void refresh(); });
  void refresh();
  return () => { active = false; offNative(); offEntitlement(); offSession(); };
}
