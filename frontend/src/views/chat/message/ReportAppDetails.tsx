import { useEffect, useRef, useState } from "react";
import { Heading, Text } from "@/components/common";
import type { AppAuthorization } from "@/discord/connections";
import { t } from "@/i18n";
import { fetchLatestAuthorization, revokeAuthorization } from "@/stores/actions/connections";
import { canRemoveApp, fetchGuildIntegrations, removeGuildApp, type AppIntegration } from "@/stores/actions/guildIntegrations";
import { applicationIconURL } from "@/utils/cdn";
import { formatDate } from "@/utils/dates";
import { timestampFromId } from "@/utils/snowflake";
import { openAlert } from "@/views/menus/alert";
import { ReportFollowUpRow } from "./ReportFollowUps";

export interface ReportedApp { id: string; name: string; icon?: string | null }

function useGrant(id: string) {
  const [grant, setGrant] = useState<AppAuthorization | null>(null);
  useEffect(() => {
    let live = true;
    void fetchLatestAuthorization(id).then((found) => { if (live) setGrant(found); }, () => {});
    return () => { live = false; };
  }, [id]);
  return grant;
}

export function AppPreview({ app }: { app: ReportedApp }) {
  const grant = useGrant(app.id);
  return <section>
    <Heading level={3} variant="heading-xs/medium">{t("aYfK/w")}</Heading>
    <div className="channelReportCard" data-stage="false">
      <span className="channelReportIcon">{app.icon && <img src={applicationIconURL(app.id, app.icon, 80)} alt="" />}</span>
      <div>
        <Text variant="body-md/medium" color="text-strong">{app.name}</Text>
        {grant && <Text variant="body-md/normal">{t("C9rUO8", { authorizedAt: formatDate(timestampFromId(grant.id), "LL") })}</Text>}
      </div>
    </div>
  </section>;
}

function Deauthorize({ app }: { app: ReportedApp }) {
  const grant = useGrant(app.id);
  const [state, setState] = useState<"pending" | "done" | "failed">();
  if (!grant) return null;
  return <ReportFollowUpRow title={t("ygG62M")} description={t("S51EKg")} danger buttonText={t(state === "done" ? "JsiUnL" : "xXpoGV")}
    disabled={state === "done"} pending={state === "pending"} error={state === "failed" ? t("zBpoc7") : undefined} onClick={() => {
      setState("pending");
      void revokeAuthorization(grant).then(() => setState("done"), () => setState("failed"));
    }} />;
}

function RemoveApp({ app, guildId }: { app: ReportedApp; guildId: string }) {
  const mounted = useRef(false);
  const [row, setRow] = useState<AppIntegration>();
  const [state, setState] = useState<"pending" | "done">();
  useEffect(() => {
    mounted.current = true;
    void fetchGuildIntegrations(guildId, () => mounted.current).then(({ apps }) => { if (mounted.current) setRow(apps.get(app.id)); }, () => {});
    return () => { mounted.current = false; };
  }, [app.id, guildId]);
  if (!row || state !== "done" && !canRemoveApp(guildId, row.application)) return null;
  return <ReportFollowUpRow title={t("WV/CsH")} description={t("FlcC+3")} danger buttonText={t(state === "done" ? "6I1F3i" : "aCJlq4")}
    disabled={state === "done"} pending={state === "pending"} onClick={() => {
      setState("pending");
      void removeGuildApp(guildId, row, () => mounted.current).then(() => setState("done"), () => {
        setState(undefined);
        openAlert({ title: t("wYqMmI"), body: t("A4Mnst") });
      });
    }} />;
}

export function AppFollowUps({ app, guildId, elements }: { app: ReportedApp; guildId?: string | null; elements: readonly { type: string }[] }) {
  if (!elements.some(({ type }) => type === "deauthorize_app")) return null;
  return <section className="messageReportFollowUps"><div className="messageReportFollowUpRows">
    <Deauthorize app={app} />
    {guildId && <RemoveApp app={app} guildId={guildId} />}
  </div></section>;
}
