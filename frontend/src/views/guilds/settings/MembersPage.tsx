import { Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { memberListFeature } from "@/stores/actions/guildSafetyPolicy";
import { ToggleSetting } from "@/views/settings/ui";
import { Members } from "../review/Members";
import { useSafetyControls } from "./SafetySetup";

interface Props { guild: Guild; busy: boolean; editable: boolean; navigate: (destination: string) => void }

export function MembersPage({ guild, busy, editable, navigate }: Props) {
  const { controls, error } = useSafetyControls(guild, busy);
  const moved = guild.features.includes(memberListFeature);
  return <div className="guildSettingsOverview">
    <Heading variant="heading-lg/semibold">{t("S40K66")}</Heading>
    <ToggleSetting title={t("jDarmy")} subtitle={t("/ee7yK")} disabled={controls.busy || !editable} value={moved}
      onChange={(value) => void controls.change({ field: "memberList", value })} />
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {moved ? <Text variant="body-md/normal" color="text-muted" className="guildMembersMoved">{tx("Bf6yxB", { onClick: "members", $link: (children, key) =>
      <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={() => navigate("member-directory")}>{children}</button> })}</Text>
      : <Members guildId={guild.id} leaveSettings={() => navigate("close")} />}
  </div>;
}
