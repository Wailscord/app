import { useEffect, useEffectEvent, useState } from "react";
import { Modal, Spinner } from "@/components/common";
import { t } from "@/i18n";
import { fetchSubscriptions, squadRole } from "@/stores/actions/billing";
import { loadSquad, type SquadRoster } from "@/stores/actions/premiumGroup";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useCurrentUser } from "@/stores/user";
import { SharePicker } from "@/views/billing/SharePicker";
import { openModal } from "@/views/menus/shared";
import { useSquadTip } from "@/views/nitroSubscription/squadTip";

interface Squad { session: PrivatePanelSession; roster: SquadRoster }

function SquadInvites({ close }: { close(): void }) {
  const owner = squadRole(useCurrentUser()) === "owner";
  const [squad, setSquad] = useState<Squad>();
  const leave = useEffectEvent(close);
  useEffect(() => {
    if (!owner) return;
    let mounted = true;
    const load = async () => {
      const session = privatePanelSession(() => mounted);
      const { squad: plan } = await fetchSubscriptions(session);
      const roster = plan && await loadSquad(session, plan);
      if (!mounted) return;
      if (roster?.canInvite) setSquad({ session, roster });
      else leave();
    };
    load().catch(() => { if (mounted) leave(); });
    return () => { mounted = false; };
  }, [owner]);
  if (squad) return <SharePicker session={squad.session} roster={squad.roster} close={close} refresh={close} />;
  return <Modal title={t("Um/7BM")} onClose={close}><Spinner aria-label={t("pfChQr")} /></Modal>;
}

export function openSquadInvites(): void {
  openModal((close) => <SquadInvites close={() => { close(); useSquadTip.setState({ shown: true }); }} />);
}
