import { useEffect } from "react";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";

export function AppName({ id }: { id: string }) {
  useApplications();
  const known = getApplication(id);
  useEffect(() => {
    if (known) return;
    loadApplication(id).catch((error: unknown) => console.warn("[audit log] Could not load an app name", error));
  }, [id, known]);
  return <strong>{known?.name ?? id}</strong>;
}
