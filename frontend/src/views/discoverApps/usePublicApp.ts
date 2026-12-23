import { useEffect, useMemo, useState } from "react";
import { gameIsRestricted } from "@/discord/games";
import { publicApplications } from "@/stores/actions/guildIntegrations";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { directoryResource, type DirectoryApplication, type DirectoryCollection } from "@/stores/appDirectory";
import { getApplication, getPublicActivity, isApplicationRestricted, loadApplication, useApplications } from "@/stores/applications";
import { getCurrentUser, useUserStore } from "@/stores/user";

export const directoryAccess = directoryResource(async (_, ids: string[]) => {
  const session = privatePanelSession(() => getCurrentUser()?.nsfw_allowed !== true);
  const records = await publicApplications(session, ids);
  const allowed = new Set<string>();
  for (const app of records.values()) if (!gameIsRestricted(app, false)) allowed.add(app.id);
  return allowed;
}, 20);

const noIds: string[] = [];
function needsCheck(app: DirectoryApplication) {
  return app.content_classification == null && !getPublicActivity(app.id);
}

export function useDirectoryAccess(rows?: DirectoryApplication[] | DirectoryCollection[]) {
  const adult = useUserStore(() => getCurrentUser()?.nsfw_allowed === true);
  const revision = useApplications((s) => !adult && s.revision);
  const ids = useMemo(() => {
    if (adult || !rows?.length) return noIds;
    const missing = new Set<string>();
    function collect(app: DirectoryApplication) {
      if (needsCheck(app) && !isApplicationRestricted(app, false)) missing.add(app.id);
    }
    for (const row of rows) {
      if ("applications" in row) row.applications.forEach(collect);
      else collect(row);
    }
    return [...missing];
  }, [rows, adult, revision]);
  const { data, loading, error } = directoryAccess.useResultWhen(ids.length > 0, ids);
  function visible(apps?: DirectoryApplication[]) {
    if (adult || !apps) return apps;
    return apps.filter((app) => !isApplicationRestricted(app, false) && (!needsCheck(app) || data?.has(app.id)));
  }
  return { visible, loading, error };
}

export function usePublicApp(source?: DirectoryApplication) {
  const id = source?.id;
  const record = useApplications(() => id ? getApplication(id) : undefined);
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    if (!id || record) return;
    let mounted = true;
    void loadApplication(id).catch(() => { if (mounted) setFailed(id); });
    return () => { mounted = false; };
  }, [id, record]);
  return useMemo(() => {
    if (!record || !source) return failed && failed === id ? null : undefined;
    return { ...source, ...record, description: record.description ?? source.description };
  }, [record, source, failed, id]);
}
