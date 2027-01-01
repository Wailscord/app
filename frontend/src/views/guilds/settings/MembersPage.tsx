import { Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { memberListFeature } from "@/stores/actions/guildSafetyPolicy";
import { ToggleSetting } from "@/views/settings/ui";
import { MemberIncident } from "../IncidentNotice";
import { Members } from "../review/Members";
import { NoMembers } from "../review/NoMembers";
import { useSafetyControls } from "./SafetySetup";

interface Props { guild: Guild; busy: boolean; editable: boolean; navigate: (destination: string) => void }

export function MembersPage({ guild, busy, editable, navigate }: Props) {
  const controls = useSafetyControls(guild, busy);
  const moved = guild.features.includes(memberListFeature);
  return <div className="guildSettingsOverview">
    <Heading variant="heading-lg/semibold">{t("S40K66")}</Heading>
    <ToggleSetting title={t("jDarmy")} subtitle={t("/ee7yK")} disabled={controls.busy || !editable} value={moved}
      onChange={(value) => void controls.change({ field: "memberList", value })} />
    <MemberIncident guildId={guild.id} />
    {moved ? <div className="guildMembersMoved"><NoMembers /><Text color="text-muted">{tx("Bf6yxB", { onClick: "members", $link: (children, key) =>
      <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={() => navigate("member-directory")}>{children}</button> })}</Text></div>
      : <Members guildId={guild.id} leaveSettings={() => navigate("close")} />}
  </div>;
}
