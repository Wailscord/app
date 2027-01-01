import { useEffect, useRef, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t, type MessageKey } from "@/i18n";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { useProjects } from "@/views/conjure/projects";

const failures = new Map<number, MessageKey>([[403, "30UxZU"], [404, "1UFWet"], [429, "T1n7hc"], [503, "ypKX9A"]]);

export function useWidgetRefresh(applicationId: string) {
  const { rows } = useProjects();
  const [pending, setPending] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!rows.some((project) => project.owned && project.application_id === applicationId)) return;
  async function run() {
    if (pending) return;
    setPending(true);
    try {
      await api("POST", `/applications/${applicationId}/widget/refresh`);
      showToast(t("um/5Kc"), { kind: "success" });
    } catch (error) {
      showToast(t(error instanceof DiscordAPIError && failures.get(error.status) || "BLKD4B"), { kind: "error" });
    } finally { if (mounted.current) setPending(false); }
  }
  return { pending, run };
}
