import { Anchor, Button, Heading, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ChatIcon, WindowLaunchIcon, XSmallIcon } from "@/icons";
import { useCan, useGuild } from "@/stores";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { setForumGuideHidden, useForumGuideHidden } from "@/stores/forumGuide";
import { proxied } from "@/platform/native";
import { assetURL } from "@/utils";
import { openGuildSettings } from "@/views/guilds/settings";
import { ModeratorsOnly } from "./ForumChecklist";

const videos = [
  { user: "AkORco", title: "yO6Fxu", file: "admin_edu_discord_birthday", messages: "34", reaction: "\u26A1\uFE0F", count: "724" },
  { user: "DPg3YM", title: "R5XnC/", file: "admin_edu_wumpus_onboarding", messages: "34", reaction: "\u{1F49E}", count: "84" },
  { user: "KIelex", title: "pt88Vb", file: "admin_edu_scientist_wumpus", messages: "7,103", reaction: "\u26A1\uFE0F", count: "724" },
] as const;
const article = "https://support.discord.com/hc/articles/14346342766743";
const ideas = ["8pEGAw", "jwfgDd", "mPKs27", "StRbvG"] as const;
const exclusive = ["m/b58M", "MuJSKw", "d/Wqvu", "GJklAw"] as const;

function Tags({ keys }: { keys: typeof ideas | typeof exclusive }) {
  return <div className="mediaGuide-tags">{keys.map((key) => <Text key={key} tag="span" variant="body-sm/medium">{t(key)}</Text>)}</div>;
}

export function MediaGuide({ channel }: { channel: Channel }) {
  const guild = useGuild(channel.guild_id);
  const manage = useCan(MANAGE_CHANNEL, channel);
  const hidden = useForumGuideHidden(channel.id);
  if (!guild || !manage || hidden) return null;
  const paid = guild.features.includes("CREATOR_MONETIZABLE") || guild.features.includes("CREATOR_MONETIZABLE_PROVISIONAL");
  return <section className="mediaGuide">
    <div className="mediaGuide-header"><ModeratorsOnly />
      <button type="button" className="forumGuide-button" aria-label={t("WAI6xu")} onClick={() => setForumGuideHidden(channel.id, true)}><XSmallIcon size="xs" /></button></div>
    <div className="mediaGuide-row">
      <div className="mediaGuide-videos">{videos.map((video) => <figure key={video.file}>
        <video src={proxied(`https://cdn.discordapp.com/assets/media_channel/${video.file}.mp4`)} autoPlay loop muted playsInline aria-hidden />
        <figcaption><div className="mediaGuide-author"><Text tag="span" variant="body-sm/semibold">{t(video.user)}</Text><Text tag="span" variant="body-xs/normal">{t("mA0IvI")}</Text></div><Text variant="body-sm/semibold" color="text-strong" lineClamp={1}>{t(video.title)}</Text>
          <Text variant="body-xs/normal" className="mediaGuide-counts"><ChatIcon size="xxs" />{video.messages}<span>{video.reaction} {video.count}</span></Text></figcaption>
      </figure>)}</div>
      <article>
        <Heading variant="heading-lg/semibold">{t(paid ? "G/7ciZ" : "IFOiit")}</Heading>
        <Text color="text-muted">{t(paid ? "GjgQO1" : "E7AO6t")}</Text>
        <Anchor href={article} className="mediaGuide-link">{t("OahzBd")}<WindowLaunchIcon size="xs" /></Anchor>
        <Tags keys={ideas} />
      </article>
    </div>
    {paid && <div className="mediaGuide-row">
      <div className="mediaGuide-images"><img src={assetURL("b58ce8ba4d6516a2.png")} alt="" /><img src={assetURL("d0f129a0c1627f7a.png")} alt="" /></div>
      <article>
        <Text tag="span" variant="footnote/semibold" className="mediaGuide-pill">{t("NChGwy")} {"\u{1F525}"}</Text>
        <Heading variant="heading-lg/semibold">{t("N/TRrT")}</Heading>
        <Text color="text-muted">{t("t3yWxG")}</Text>
        <Tags keys={exclusive} />
        <Button className="mediaGuide-action" onClick={() => openGuildSettings(guild.id, "subscriptions")}>
          {t(guild.features.includes("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE") ? "n0q7sI" : "QoYdie")}</Button>
      </article>
    </div>}
  </section>;
}
