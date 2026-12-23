import { useEffect, useMemo, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import type { ScreeningForm } from "@/stores/actions/memberScreening";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { previewNewcomer } from "@/stores/actions/rolePreview";
import type { OnboardingDraft } from "@/stores/actions/serverOnboarding";
import { guideReady, guideStarted } from "@/stores/actions/serverOnboardingGuide";
import { guildIconURL, guildSplashURL } from "@/utils/cdn";
import { Steps } from "../GuildOnboarding";
import { newcomerPrompts } from "../onboarding";
import { guildAcronym } from "../ordering";

interface Props {
  guild: Guild;
  value: OnboardingDraft;
  session: PrivatePanelSession;
  close(): void;
  done(): void;
}

export default function ServerOnboardingPreview({ guild, value, session, close, done }: Props) {
  const id = guild.id;
  const welcome = useMemo(() => newcomerPrompts(id, { ...value, enabled: true }), [id, value]);
  const [intro, showIntro] = useState(true);
  const [rules, setRules] = useState<ScreeningForm | null>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const screening = guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") && !guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL");
  useEffect(() => {
    if (!screening) { setRules(null); return; }
    let mounted = true;
    void session.request<ScreeningForm>("GET", `/guilds/${id}/member-verification`, undefined, { with_guild: ["false"] }).then((data) => {
      if (!mounted) return;
      const terms = data?.form_fields?.find((field) => field.field_type === "TERMS");
      if (terms?.values?.length && terms.values.every((rule) => typeof rule === "string")) setRules({ version: data.version, form_fields: [terms] });
      else setRules(null);
    }, () => { if (mounted) fail(true); });
    return () => { mounted = false; };
  }, [screening, id, session, attempt]);
  const splash = guildSplashURL(guild);
  function finish(answers: Set<string>) {
    try { session.assertCurrent(); } catch { fail(true); return; }
    const channelIds = new Set(value.default_channel_ids), roles = new Set<string>();
    for (const prompt of welcome.prompts) for (const option of prompt.options) {
      if (!answers.has(option.id)) continue;
      for (const role of option.role_ids ?? []) roles.add(role);
      for (const channel of option.channel_ids ?? []) channelIds.add(channel);
    }
    const guide = guideStarted(value.guide) && guideReady(value.guide) ? value.guide : undefined;
    if (previewNewcomer(id, roles, { channelIds, guide })) done();
    else fail(true);
  }
  function advance() {
    if (welcome.prompts.length || welcome.connections.length || rules) showIntro(false);
    else finish(new Set());
  }
  function reload() {
    showIntro(true);
    fail(false);
    setRules(undefined);
    retry(attempt + 1);
  }
  return <Modal size="xxl" className="obNewMemberPreview" title={t("PxbiAf")} onClose={close}>
    <div className="guildWelcome">
      {splash && <img className="guildWelcomeSplash" src={splash} alt="" />}
      {failed ? <div className="guildWelcomeCover"><Text role="alert">{t("4sILBU")}</Text><Button onClick={reload}>{t("w3ND8L")}</Button></div>
        : intro || rules === undefined ? <div className="guildWelcomeCover">
          {guild.icon ? <img alt="" src={guildIconURL(guild, 256)} /> : <div className="guildWelcomeInitials">{guildAcronym(guild.name)}</div>}
          <p>{t("j59F/c", { guildName: guild.name })}</p><h1>{t("Alcl/e")}</h1>
          {rules === undefined ? <Spinner /> : <Button onClick={advance}>{t("VVFjAC")}</Button>}
        </div> : <Steps welcome={welcome} account={session.account} sending={false} reload={reload} preview={{ rules: rules ?? undefined, finish }} />}
    </div>
  </Modal>;
}
