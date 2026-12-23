import { lazy, Suspense, useId, useLayoutEffect } from "react";
import { attachModHost, useModView } from "./state";

const ModView = lazy(() => import("./index"));

export function ModViewHost({ guildId, leaveSettings }: { guildId?: string; leaveSettings?: () => void }) {
  const id = useId();
  const host = guildId ? id : undefined;
  const target = useModView((s) => s.target?.host === host ? s.target : undefined);
  useLayoutEffect(() => attachModHost(id, guildId), [id, guildId]);
  if (!target) return null;
  return <Suspense fallback={null}><ModView key={target.id} review={target.review} close={target.close}
    leave={() => { target.close(); leaveSettings?.(); }} /></Suspense>;
}
