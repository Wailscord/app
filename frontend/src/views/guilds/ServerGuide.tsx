import { useEffect, useRef, useState } from "react";
import { Avatar, Button, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, CircleCheckIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { useGuildChannels, useGuildStore, useMember, useUser } from "@/stores";
import { isGuideNewcomer } from "@/stores/guildPages";
import { getMemberActions, useMemberActions } from "@/stores/actions/memberActions";
import { useRolePreview } from "@/stores/rolePreview";
import { DiscordAPIError, requestMembers } from "@/stores/actions";
import { displayAvatarURL, displayName } from "@/utils";
import { ChannelIcon } from "./ChannelIcon";
import { fetchGuide, guideSections, type ServerGuide } from "./guide";
import { guideThumbnail } from "./guideMedia";
import "./serverGuide.css";

interface GuideProps {
  guild: Guild;
  accountId: string;
  itemId?: string;
  visit: (id: string, full: boolean) => void;
}

function Welcome({ guildId, welcome, name }: { guildId: string; welcome: NonNullable<ServerGuide["welcome_message"]>; name: string }) {
  const authorId = welcome.author_ids[0];
  const author = useUser(authorId);
  const member = useMember(guildId, authorId);
  useEffect(() => {
    if (authorId) requestMembers(guildId, [authorId]);
  }, [guildId, authorId]);
  return <div className="serverGuide-welcome">
    {author && <Avatar aria-hidden src={displayAvatarURL(author, member, guildId)} />}
    <div>
      <Text variant="body-md/semibold" color="text-strong">{author ? displayName(author, member) : t("30mdIx")}</Text>
      <Text>{welcome.message.replaceAll("[@username]", () => `@${name}`)}</Text>
    </div>
  </div>;
}

export function GuideContent({ guild, accountId, itemId, visit }: GuideProps) {
  const guildId = guild.id;
  const me = useUser(accountId);
  const member = useMember(guildId, accountId);
  useGuildChannels(guildId);
  useGuildStore((store) => store.v);
  const preview = useRolePreview(guildId)?.newcomer?.guide;
  const [loaded, setGuide] = useState<ServerGuide | null>();
  const guide = preview ?? loaded;
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preview) return;
    let active = true;
    fetchGuide(guildId, accountId).then((result) => {
      if (active) setGuide(result);
    }, (reason: unknown) => {
      if (active) setError(reason instanceof DiscordAPIError && reason.status === 403
        ? "You don't have access to this server guide." : "Couldn't load the server guide.");
    });
    return () => { active = false; };
  }, [guildId, accountId, attempt, preview]);
  useEffect(() => { selected.current?.scrollIntoView({ block: "nearest" }); }, [guide, itemId]);

  const progress = useMemberActions(() => getMemberActions(guildId));
  const newcomer = !!preview || isGuideNewcomer(member);
  const { sections, found } = guide ? guideSections(guide, itemId, newcomer) : { sections: [], found: false };
  useEffect(() => {
    if (!error && guide !== undefined && (!guide || (!newcomer && !sections.length))) {
      navigate(channelPath(guildId), { replace: true });
    }
  }, [guildId, error, guide, newcomer, sections.length]);

  if (error) return <div className="serverGuide-notice" role="alert">
    <Text>{error}</Text>
    <Button size="small" variant="secondary" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("7/ZrpS")}</Button>
  </div>;
  if (guide === undefined) return <Text className="serverGuide-notice" role="status">{t("lfzt24")}</Text>;
  const welcome = newcomer ? guide?.welcome_message : undefined;
  if (!welcome?.message && !sections.length) return <Text className="serverGuide-notice" role="status" color="text-subtle">
    {guide ? "There are no guide channels you can view." : "This server hasn't published a guide yet."}
  </Text>;
  return <>
    {welcome?.message && <Welcome guildId={guildId} welcome={welcome} name={displayName(me, member)} />}
    {itemId && !found && <Text role="status" className="serverGuide-notice" color="text-subtle">That guide item is unavailable.</Text>}
    {sections.map(({ title, rows }) => <section key={title} className="serverGuide-section">
      <Heading variant="heading-lg/semibold">{t(title)}</Heading>
      <div className="serverGuide-list">
        {rows.map(({ item, channel, selected: current }) => {
          const task = title === "roY/wu";
          const image = guideThumbnail(item, task);
          const done = task && !!progress?.completed.has(channel.id);
          return <button key={channel.id} type="button" className="serverGuide-row"
            aria-label={task ? t("FXFkPg", { title: `${item.title}, #${channel.name}`, status: t(done ? "g62IJl" : "DaELnU") }) : undefined}
            aria-current={current || undefined} ref={current ? selected : undefined} onClick={(event) => visit(channel.id, event.shiftKey || task)}>
            {image ? <img className="serverGuideThumb" src={image} alt="" width={task ? 48 : 32} height={task ? 48 : 32} />
              : <ChannelIcon channel={channel} guild={guild} />}
            <span className="serverGuide-label">
              <Text tag="span" variant="body-md/semibold" color="text-strong">{item.title}</Text>
              {item.description && <Text tag="span" variant="body-sm/normal">{item.description}</Text>}
              <Text tag="span" variant="body-sm/normal" color="text-subtle">#{channel.name}</Text>
            </span>
            {done ? <CircleCheckIcon size="md" className="serverGuide-done" /> : <ChevronSmallRightIcon size="xs" />}
          </button>;
        })}
      </div>
    </section>)}
  </>;
}
