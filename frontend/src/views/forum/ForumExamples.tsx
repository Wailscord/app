import { Fragment, useState } from "react";
import { Button, Heading, Modal, TabBar, Text } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { ChatIcon } from "@/icons";
import { can, getGuild, useCan } from "@/stores";
import { memberCount } from "@/stores/channelNotices";
import { DiscoveryContent, dismissDiscoveryContent, isDiscoveryContentDismissed } from "@/stores/discovery";
import { assetURL, Permissions } from "@/utils";
import { openCreateChannelModal } from "@/views/menus/modals";
import { openModal } from "@/views/menus/shared";
import "./forumExamples.css";

const avatars = {
  skaterdood12: "8b9e0ddc76afa526.png", pocketman: "16b25e0cf166698d.png", ladydaisy: "6011f35d14cdcf7f.png", kittyx: "52a68ae4cbfadd1b.png",
};
type Name = keyof typeof avatars;
type Post = [user: Name, tag: number | null, title: MessageKey, messages: number, reactions: number, attachment?: string];
interface Example { name: MessageKey; label: MessageKey; tags: MessageKey[]; posts: Post[]; preview: { title: MessageKey; messages: MessageKey[] } }

const examples: Example[] = [
  { name: "HTA517", label: "TDOyPg", tags: ["/XjSo3", "Af/56e", "LNsW0L"], posts: [
    ["pocketman", 2, "g1hPkw", 8, 0, "ff7fd9a90d702a25.png"], ["skaterdood12", 1, "5GM0TY", 17, 11],
    ["ladydaisy", 2, "2LpQS8", 18, 15], ["kittyx", 0, "gFI7Lw", 2, 0, "0d303ee5beec2287.png"],
  ], preview: { title: "5GM0TY", messages: ["zEDYfk", "+XGMDs", "z0qmHN"] } },
  { name: "IHjjY/", label: "iLeWrd", tags: ["ogyxel", "S97ZXx", "d6GdP4"], posts: [
    ["ladydaisy", 0, "aOyKZ9", 8, 11, "633923dbe21cc7ec.png"], ["pocketman", 1, "EQIrvX", 24, 0],
    ["skaterdood12", 1, "f9n6Ue", 15, 17], ["kittyx", 2, "lCjd1A", 2, 0, "6ba34d72a17034a2.png"],
  ], preview: { title: "f9n6Ue", messages: ["VeQaUn", "lwjElH", "RNqQmI"] } },
  { name: "x3drh1", label: "kEMWrG", tags: ["5jLvfc", "lRgWdQ", "Hy4EP0"], posts: [
    ["skaterdood12", null, "to6uUe", 11, 17, "625651f82bbdecd8.png"], ["pocketman", 1, "dsQXOj", 24, 0],
    ["ladydaisy", 0, "XL/bba", 18, 15], ["kittyx", null, "XSYHP3", 2, 0, "e6ef93adc3b9eff4.png"],
  ], preview: { title: "to6uUe", messages: ["6DyhGl", "BLiuYI", "PYLKhH"] } },
];
const ages = [["N9M4N1", 10], ["N9M4N1", 24], ["N9M4N1", 40], ["p0KedC", 1]] as const;
const speakers: Name[] = ["skaterdood12", "pocketman", "ladydaisy"];

function ExamplePost({ post: [user, tag, title, messages, reactions, attachment], tags, age }: { post: Post; tags: MessageKey[]; age: (typeof ages)[number] }) {
  return <div className="forumExample-post">
    <div>
      <div className="forumExample-line body-xs/medium"><img src={assetURL(avatars[user])} alt="" width={16} height={16} />{user}
        {tag != null && <span className="forumExample-inlineTag">{t(tags[tag])}</span>}</div>
      <Heading variant="heading-sm/semibold" className="forumExample-title">{t(title)}</Heading>
      <div className="forumExample-line body-xs/medium"><ChatIcon size="xs" />{messages}{reactions > 0 && <span>{"\u2764\uFE0F"} {reactions}</span>}<span>{t(age[0], { count: age[1] })}</span></div>
    </div>
    {attachment && <img className="forumExample-attachment" src={assetURL(attachment)} alt="" />}
  </div>;
}

function ExampleChannel({ example }: { example: Example }) {
  return <div className="forumExample" role="img" aria-label={t(example.label)}>
    <div className="forumExample-browser">
      <div className="forumExample-tags">{example.tags.map((tag) => <Text key={tag} tag="span" variant="body-xs/medium" color="text-strong">{t(tag)}</Text>)}</div>
      {example.posts.map((post, index) => <ExamplePost key={post[2]} post={post} tags={example.tags} age={ages[index]} />)}
    </div>
    <div className="forumExample-preview">
      <div className="forumExample-previewIcon"><ChatIcon size="md" /></div>
      <Heading variant="heading-lg/semibold">{t(example.preview.title)}</Heading>
      {example.preview.messages.map((message, index) => <Fragment key={message}><div className="forumExample-message">
        <img src={assetURL(avatars[speakers[index]])} alt="" width={40} height={40} />
        <div><Text variant="body-sm/semibold" color="text-strong">{speakers[index]}{index === 0 && <span className="forumExample-op footnote/semibold">{t("fyE8sH")}</span>}</Text>
          <Text variant="body-sm/normal">{t(message)}</Text></div>
      </div></Fragment>)}
      <Text variant="body-sm/normal" color="text-muted" className="forumExample-input">{t("YzpScd")}</Text>
    </div>
  </div>;
}

function ForumExamples({ guildId, upsell, close }: { guildId: string; upsell?: boolean; close(): void }) {
  const [tab, setTab] = useState("0");
  const guild = getGuild(guildId);
  const manage = useCan(Permissions.MANAGE_CHANNELS, guild);
  return <Modal className="forumExamplesModal" size="dynamic" title={t("6S6WCQ")} subtitle={t("I2BA8K")} onClose={close}
    footer={manage && <>
      <Button variant={upsell ? "secondary" : undefined} onClick={close}>{t(upsell ? "TulDPl" : "NX+WJN")}</Button>
      {upsell && guild && <Button onClick={() => { close(); openCreateChannelModal(guild, false, undefined, undefined, "forum"); }}>{t("1X8SK/")}</Button>}
    </>}>
    <TabBar items={examples.map(({ name }, index) => ({ id: String(index), label: t(name) }))} selected={tab} onSelect={setTab} aria-label={t("6S6WCQ")} />
    <ExampleChannel example={examples[Number(tab)]} />
  </Modal>;
}

export const openForumExamples = (guildId: string) => openModal((close) => <ForumExamples guildId={guildId} close={close} />);

export function offerForums(guildId: string) {
  const guild = getGuild(guildId);
  if (!guild?.features.includes("COMMUNITY") || !can(Permissions.MANAGE_CHANNELS, guild) || memberCount(guild) < 200 ||
    isDiscoveryContentDismissed(DiscoveryContent.FORUM_CHANNEL_UPSELL_MODAL)) return;
  openModal((close) => <ForumExamples guildId={guildId} upsell close={() => {
    void dismissDiscoveryContent(DiscoveryContent.FORUM_CHANNEL_UPSELL_MODAL).catch(() => { });
    close();
  }} />);
}
