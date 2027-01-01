import { useCallback, useEffect, useState } from "react";
import { Button, Text, cx } from "@/components/common";
import { useMediaQuery } from "@/components/common/useMediaQuery";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { useGuildChannels, useGuildStore, useMember } from "@/stores";
import { DiscordAPIError } from "@/stores/actions";
import { fetchGuildProfile, type GuildProfile } from "@/stores/actions/guilds";
import { isGuideNewcomer } from "@/stores/guildPages";
import { useRolePreview } from "@/stores/rolePreview";
import { fetchGuide, guideItems, type ServerGuide } from "./guide";
import { GuideHeader } from "./GuideHeader";
import { GuideFinished, GuideResources, SidebarResources } from "./GuideResources";
import { GuideTasks, GuideWelcome } from "./GuideWelcome";
import { ProfileDetails } from "./ProfileDetails";
import "./serverGuide.css";

interface GuideProps {
  guild: Guild;
  accountId: string;
  itemId?: string;
  crowded: boolean;
  visit: (id: string, full: boolean, resource?: string) => void;
}

function useGuide(guildId: string, accountId: string) {
  const preview = useRolePreview(guildId)?.newcomer?.guide;
  const [loaded, setLoaded] = useState<ServerGuide | null>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (preview) return;
    let active = true;
    fetchGuide(guildId, accountId).then((result) => {
      if (active) setLoaded(result);
    }, (reason: unknown) => {
      if (active) setError(reason instanceof DiscordAPIError && reason.status === 403
        ? "You don't have access to this server guide." : "Couldn't load the server guide.");
    });
    return () => { active = false; };
  }, [guildId, accountId, attempt, preview]);
  return { guide: preview ?? loaded, preview: !!preview, error, retry: () => { setError(""); setAttempt(attempt + 1); } };
}

function useGuildProfile(guildId: string, shown: boolean) {
  const [profile, setProfile] = useState<GuildProfile>();
  useEffect(() => {
    if (!shown || profile) return;
    let active = true;
    fetchGuildProfile(guildId).then((result) => {
      if (active) setProfile(result);
    }, () => {});
    return () => { active = false; };
  }, [guildId, shown, profile]);
  return profile;
}

export function GuidePage({ guild, accountId, itemId, crowded, visit }: GuideProps) {
  const guildId = guild.id;
  const member = useMember(guildId, accountId);
  useGuildChannels(guildId);
  useGuildStore((store) => store.v);
  const { guide, preview, error, retry } = useGuide(guildId, accountId);
  const newcomer = preview || isGuideNewcomer(member);
  const single = useMediaQuery("(max-width: 1300px)") || crowded;
  const profile = useGuildProfile(guildId, !single);
  const scrollTo = useCallback((node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" }), []);
  const leave = guide !== undefined && (!guide || !newcomer && !guide.resource_channels?.length);
  useEffect(() => {
    if (leave) navigate(channelPath(guildId), { replace: true });
  }, [guildId, leave]);
  if (leave || !guide && !error && !newcomer) return null;

  const { tasks, resources, found } = guide ? guideItems(guide, itemId, newcomer) : { tasks: [], resources: [], found: true };
  const welcome = newcomer && guide?.welcome_message;
  return <div className="serverGuide">
    <div className="serverGuide-width"><GuideHeader guild={guild} /></div>
    <div className={cx("serverGuide-width", "serverGuide-content")}>
      <div className="serverGuide-main">
        {error && <div className="serverGuide-notice" role="alert">
          <Text>{error}</Text>
          <Button size="small" variant="secondary" onClick={retry}>{t("7/ZrpS")}</Button>
        </div>}
        {itemId && !found && <Text role="status" className="serverGuide-notice" color="text-subtle">That guide item is unavailable.</Text>}
        {welcome && welcome.message && <GuideWelcome guild={guild} accountId={accountId} welcome={welcome} />}
        <GuideTasks guild={guild} rows={tasks} visit={visit} scrollTo={scrollTo} />
        {(!newcomer || single) && <GuideResources rows={resources} visit={visit} scrollTo={scrollTo} />}
        {guide && !newcomer && !resources.length && <GuideFinished guildId={guildId} />}
      </div>
      {!single && <aside className="serverGuide-sidebar">
        {profile && <div className="discovery-profile"><ProfileDetails guild={profile} /></div>}
        {newcomer && <SidebarResources rows={resources} visit={visit} scrollTo={scrollTo} />}
      </aside>}
    </div>
  </div>;
}
