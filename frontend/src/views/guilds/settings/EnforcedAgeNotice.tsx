import { useState, type ReactNode } from "react";
import { Anchor } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { tx } from "@/i18n";
import { ageGroupControls } from "@/stores/actions/ageGroup";
import { enforcedAgeRestriction } from "@/stores/actions/serverAccessPolicy";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";

const ticket = "https://support.discord.com/hc/requests/new?ticket_form_id=1500000547262";

export function useEnforcedAge(guild: Guild) {
  return useExperimentBucket("2026-08-tiny-bronco") === 1 && enforcedAgeRestriction(guild);
}

export function EnforcedAgeNotice() {
  const user = useCurrentUser();
  const gates = useDataRestrictions((state) => state.ageGates);
  const [verify, setVerify] = useState(false);
  const adult = ageGroupControls(user?.age_verification_status, gates, true).group === "adult";
  const hooks = {
    handleOnSubmitTicketHook: ticket, handleOnConfirmAgeHook: "confirm",
    $link: (children: ReactNode, key: string, target?: string) => target === "confirm" ?
      <button key={key} type="button" className="anchor" onClick={() => setVerify(true)}>{children}</button> : <Anchor key={key} href={ticket}>{children}</Anchor>,
  };
  return <>
    <InlineNotice>{tx(adult ? "OHS3mC" : "dA3UoS", hooks)}</InlineNotice>
    {verify && <AgeVerification onClose={() => setVerify(false)} />}
  </>;
}
