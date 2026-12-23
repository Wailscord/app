import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Popout, Spinner, Text, TextBadge, cx, useFocusLock } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { ChevronSmallDownIcon, NitroWheelIcon } from "@/icons";
import type { MarkdownNode } from "@/markdown";
import { getChannel } from "@/stores/channel";
import { packExperiment } from "@/stores/emojiPacks";
import { useExperimentBucket } from "@/stores/experiments";
import { canReadHistory, canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, getGuilds, getRole, isJoinedGuild } from "@/stores/guild";
import { navigate } from "@/router";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { emojiURL, guildIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { guildAcronym } from "@/views/guilds/ordering";
import { joinDiscoveredServer } from "@/views/guilds/visitDiscoveredServer";
import { openNitroPurchase, openNitroPurchaseForServer } from "@/views/nitroOrbs";
import { currentEmojiPackScope, openEmojiPacks, useHasEmojiPackTarget, type EmojiPackScope } from "./emojiPackTarget";
import { lookupEmojiSource, type EmojiSource, type PreviewEmoji } from "./emojiSource";
import "./emojiSource.css";

type CustomEmoji = Extract<MarkdownNode, { type: "customEmoji" }>;
type GuildSource = Extract<EmojiSource, { type: "GUILD" }>;
export const EmojiSourceContext = createContext<EmojiPackScope | null>(null);
const packHelp = "https://support.discord.com/hc/articles/43925773089175";

function current(scope: EmojiPackScope) {
  return currentEmojiPackScope(scope) && canReadHistory(getChannel(scope.channelId));
}

export function MessageEmoji({ node, children }: { node: CustomEmoji; children: ReactNode }) {
  const scope = useContext(EmojiSourceContext);
  if (!scope || !snowflake(node.emojiId)) return children;
  return <EmojiTrigger scope={scope} node={node}>{children}</EmojiTrigger>;
}

export function MessageUnicodeEmoji({ node, src, children }: { node: Extract<MarkdownNode, { type: "emoji" }>; src: string; children: ReactNode }) {
  const scope = useContext(EmojiSourceContext);
  if (!scope) return children;
  return <Popout position="top" renderPopout={() => <UnicodeDetails name={node.name} src={src} />}>
    <button className="messageEmojiTrigger wc-focus-ring" type="button" aria-haspopup="dialog" aria-label={node.name}
      onClick={(event) => event.stopPropagation()}>{children}</button>
  </Popout>;
}

function UnicodeDetails({ name, src }: { name: string; src: string }) {
  const dialog = useRef<HTMLDivElement>(null);
  useFocusLock(dialog);
  const label = name === ":pizza:" && getLocale().startsWith("en-") ? t("1knDPI", { emojiName: name }) : name;
  return <div ref={dialog} role="dialog" aria-label={label} tabIndex={-1} className="emojiSourcePopout" onClick={(event) => event.stopPropagation()}>
    <div className="sourceEmojiSection"><div className="sourceEmojiIdentity">
      <img className="emoji jumboable" src={src} alt="" draggable={false} />
      <div>
        <Text variant="body-md/semibold" selectable>{label}</Text>
        <Text variant="body-sm/normal">{t("sXdH8c")}</Text>
      </div>
    </div></div>
  </div>;
}

function EmojiTrigger({ scope, node, children }: { scope: EmojiPackScope; node: CustomEmoji; children: ReactNode }) {
  const [lookup, setLookup] = useState<{ scope: EmojiPackScope; source?: EmojiSource | null }>();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => cancel.current?.(), [scope]);
  function open() {
    if (!current(scope)) return;
    setLookup({ scope });
    cancel.current = lookupEmojiSource(node.emojiId, (source) => {
      if (current(scope)) setLookup({ scope, source });
    });
  }
  function close() {
    cancel.current?.();
    cancel.current = undefined;
    setLookup(undefined);
  }
  return <Popout position="top" shouldShow={lookup?.scope === scope} onRequestOpen={open} onRequestClose={close}
    renderPopout={({ closePopout }) => <EmojiDetails scope={scope} node={node} source={lookup?.source} close={closePopout} />}>
    <button className="messageEmojiTrigger wc-focus-ring" type="button" aria-haspopup="dialog" aria-label={node.name}
      onClick={(event) => event.stopPropagation()}>{children}</button>
  </Popout>;
}

function guildDescription(guild: GuildSource, id: string, scope: EmojiPackScope, premium: boolean): MessageKey {
  const record = getGuild(guild.id);
  if (!record || !isJoinedGuild(guild.id)) {
    if (guild.discoverable) return premium ? "xE9WGt" : "FJ6Z01";
    return premium ? "0LMpW+" : "U6vLcA";
  }
  const emoji = record.emojis.find((item) => item.id === id);
  const member = getMember(guild.id, scope.account);
  const local = guild.id === scope.guildId;
  if (!canViewGuildContent(guild.id) || !emoji || emoji.available === false || member?.pending ||
      (!local && scope.guildId && !can(Permissions.USE_EXTERNAL_EMOJIS, getChannel(scope.channelId)))) return "xFb68j";
  if (emoji.roles?.length) {
    const subscribed = emoji.roles.some((role) => getRole(guild.id, role)?.tags?.subscription_listing_id != null);
    if (!emoji.roles.some((role) => member?.roles.includes(role))) {
      if (!subscribed || record.features.includes("CREATOR_MONETIZABLE_RESTRICTED")) return "xFb68j";
      const subscriber = member?.roles.some((role) => getRole(guild.id, role)?.tags?.subscription_listing_id != null);
      return subscriber ? "vLklfF" : "g8i/bf";
    }
    if (subscribed && premium) return "Eoynp0";
  }
  if (premium) return local ? "hU4kIe" : "GM0xaX";
  return local ? "ICPhqa" : "jQy3aM";
}

function Preview({ name, emojis, animate }: { name: string; emojis: PreviewEmoji[]; animate: boolean }) {
  if (!emojis.length) return null;
  return <div className="sourceEmojiPreview" role="group" aria-label={name}>
    {emojis.map((emoji) => <img key={emoji.id} src={emojiURL(emoji.id, animate && emoji.animated, 32)}
      alt={`:${emoji.name}:`} title={`:${emoji.name}:`} draggable={false} />)}
  </div>;
}

function GuildDetails({ guild, animate }: { guild: GuildSource; animate: boolean }) {
  const joined = useAccess(() => isJoinedGuild(guild.id));
  const icon = guild.icon && (joined || guild.discoverable) ? guildIconURL({ id: guild.id, icon: guild.icon }, 32, animate) : undefined;
  const [expanded, setExpanded] = useState(false);
  return <section className="sourceGuild">
    <Text variant="body-sm/medium" color="text-subtle">{t(joined ? "ohTzZH" : "eLfh+a")}</Text>
    <div className="sourceGuildIdentity">
      {icon ? <img src={icon} alt="" /> : <span aria-hidden="true">{guildAcronym(guild.name)}</span>}
      <div>
        <Text variant="heading-sm/semibold">{guild.name}</Text>
        <Text variant="body-xs/normal" color="text-subtle">
          {guild.online != null && <span className="sourceGuildOnline">{t("LC+S+m", { membersOnline: guild.online })}</span>}
          {t(guild.discoverable ? "inyJqO" : "H29mx4")}
        </Text>
      </div>
    </div>
    {!joined && guild.previews.length > 1 && <>
      <button type="button" className="sourceGuildMore wc-focus-ring" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t("pnsAS2")}
      </button>
      {expanded && <Preview name={guild.name} emojis={guild.previews} animate={animate} />}
    </>}
  </section>;
}

export function ReactionSource({ id, name, animated, close }: { id: string; name: string; animated: boolean; close(): void }) {
  const scope = useContext(EmojiSourceContext);
  const [detail, setDetail] = useState<{ scope: EmojiPackScope; source?: EmojiSource | null }>();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => cancel.current?.(), [scope, id]);
  if (!scope || !current(scope) || !snowflake(id) || getGuilds().some((g) => g.emojis.some((emoji) => emoji.id === id))) return null;
  if (detail?.scope === scope) return <div className="reactionEmojiDetails">
    <EmojiDetailsContent scope={scope} node={{ type: "customEmoji", name, animated, emojiId: id }} source={detail.source} close={close} embedded />
  </div>;
  return <button type="button" className="reactionDetailButton" onClick={() => {
    if (!current(scope)) return;
    setDetail({ scope });
    cancel.current = lookupEmojiSource(id, (source) => { if (current(scope)) setDetail({ scope, source }); });
  }}>{t("Igv+LS")} <ChevronSmallDownIcon size="xs" /></button>;
}

interface DetailsProps {
  scope: EmojiPackScope; node: CustomEmoji; source?: EmojiSource | null; close(): void;
}

function EmojiDetails(props: DetailsProps) {
  const dialog = useRef<HTMLDivElement>(null);
  useFocusLock(dialog);
  const pack = useExperimentBucket(packExperiment) === 1 && props.source?.type === "PACK" && props.source.pack != null;
  return <div ref={dialog} role="dialog" aria-label={props.node.name} tabIndex={-1} aria-busy={props.source === undefined}
    className={cx("emojiSourcePopout", pack && "packEmojiPopout")} onClick={(event) => event.stopPropagation()}>
    <EmojiDetailsContent {...props} />
  </div>;
}

function EmojiDetailsContent({ scope, node, source, close, embedded }: DetailsProps & { embedded?: boolean }) {
  const me = useCurrentUser();
  const premium = (me?.premium_type ?? 0) > 0;
  const tier2 = me?.premium_type === 2;
  const reduced = useReducedMotion();
  const animate = useUserSetting(animateEmoji) && !reduced;
  const target = useHasEmojiPackTarget(scope.channelId);
  const enabled = useExperimentBucket(packExperiment) === 1;
  const pack = enabled && source?.type === "PACK" ? source.pack : null;
  const guild = source?.type === "GUILD" ? source : null;
  const description = useAccess(() => guild && guildDescription(guild, node.emojiId, scope, premium));
  const upsell = !premium && (description === "ICPhqa" || description === "jQy3aM" || description === "FJ6Z01");
  function purchase() {
    if (!current(scope) || getCurrentUser()?.premium_type === 2) return;
    close();
    if (guild && description === "FJ6Z01") openNitroPurchaseForServer({ name: guild.name, join: () => joinDiscoveredServer(guild.id) });
    else openNitroPurchase();
  }
  function join() {
    if (!guild || !current(scope)) return;
    close();
    joinDiscoveredServer(guild.id);
  }
  if (source === undefined) return <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} animated={!reduced} />;
  return <>
      <div className="sourceEmojiSection">
        {(!embedded || !pack) && <div className="sourceEmojiIdentity">
          {!embedded && <img className="emoji jumboable" src={emojiURL(node.emojiId, animate && node.animated, 96)} alt="" draggable={false} />}
          <div>
            {!embedded && <Text variant="body-md/semibold" selectable>{node.name}</Text>}
            {!pack && <Text variant="body-sm/normal">
              {source?.type === "APPLICATION" ? t("uERlTd", { appName: source.name })
                : source?.type === "PACK" ? tx("/jdd/7", { helpdeskArticle: packHelp,
                  $link: (children, key) => <Anchor key={key} href={packHelp}>{children}</Anchor> })
                : tx(description ?? "xFb68j", { openPremiumSettings: "nitro",
                  $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={purchase}>{children}</button> })}
            </Text>}
          </div>
        </div>}
        {upsell && <Button fullWidth size="small" className="sourceEmojiAction" onClick={purchase}>{t("gl/XHJ")}</Button>}
        {guild && (description === "vLklfF" || description === "g8i/bf") && <Button fullWidth size="small" className="sourceEmojiAction" onClick={() => {
          close();
          navigate(`/channels/${guild.id}/role-subscriptions`);
        }}>{t(description === "vLklfF" ? "yma8Vp" : "nN2DIo")}</Button>}
        {description === "xE9WGt" && <Button fullWidth size="small" className="sourceEmojiAction" onClick={join}>{t("riu2R5")}</Button>}
        {pack && <>
          <div className="sourcePackHeading">
            <NitroWheelIcon size="sm" />
            <Text variant="body-sm/medium">{t("leUgZw")}</Text>
            <TextBadge>{t("oW0eUd")}</TextBadge>
          </div>
          <Preview name={pack.name} emojis={pack.previews} animate={animate} />
          {(!tier2 || target) && <Button fullWidth className="sourceEmojiAction" onClick={tier2 ? () => {
            if (!current(scope)) return;
            close();
            openEmojiPacks(scope.channelId, pack.id);
          } : purchase}>{t(tier2 ? "DtK5IG" : "gl/XHJ")}</Button>}
        </>}
      </div>
      {guild && <GuildDetails guild={guild} animate={animate} />}
  </>;
}
