import { useLayoutEffect, useState, type RefObject } from "react";
import { Button, Checkbox, Modal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { useIncident } from "@/stores/actions/guildIncidents";
import { resolutionChoices, reviewIncidentResolution, type IncidentResolution, type ResolutionReason } from "@/stores/actions/resolveIncident";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { openModal } from "@/views/menus/shared";

export function openResolveIncident(guildId: string, alert?: string): void {
  const alive = { current: true };
  const review = reviewIncidentResolution(guildId, () => alive.current, alert);
  if (review) openModal((close) => <ResolveIncident review={review} alive={alive} close={close} />);
}

function ResolveIncident({ review, alive, close }: { review: IncidentResolution; alive: RefObject<boolean>; close(): void }) {
  const incident = useIncident(useGuild(review.guildId));
  const connected = useLurkingStore(review.current);
  const allowed = useAccess(review.current);
  const [selected, setSelected] = useState<ResolutionReason[]>([]);
  const [pending, setPending] = useState(false);
  const active = connected && allowed && (pending || review.matches(incident));
  useLayoutEffect(() => {
    alive.current = active;
    if (!active) close();
    return () => { alive.current = false; };
  }, [active, alive, close]);
  if (!active) return null;
  const cancel = () => { alive.current = false; close(); };
  async function submit() {
    if (pending || !alive.current) return;
    setPending(true);
    try {
      await review.submit(selected);
      if (!alive.current || !review.current()) return;
      cancel();
      showToast(t("TcFR5k"), { kind: "success" });
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof DOMException && error.name === "AbortError") cancel();
      else setPending(false);
      if (review.current()) showToast(t("zBpoc7"), { kind: "error" });
    }
  }
  return <Modal title={t("1zmw/H")} subtitle={t("nF79oO")} dismissable={!pending}
    onClosing={() => { alive.current = false; }} onClose={cancel} footer={<>
      <Button variant="secondary" disabled={pending} onClick={cancel}>{t("ETE/oC")}</Button>
      <Button disabled={pending} submitting={pending} onClick={submit}>{t("Gh3A0O")}</Button>
    </>}>
    <div role="group" aria-label={t("1zmw/H")} style={{ display: "grid", gap: "var(--space-12)" }}>
      {resolutionChoices.map(({ reason, label }) => <Checkbox key={reason} checked={selected.includes(reason)} disabled={pending}
        onChange={(checked) => setSelected((previous) => checked ? [...previous, reason] : previous.filter((item) => item !== reason))}>
        {t(label)}
      </Checkbox>)}
    </div>
  </Modal>;
}
