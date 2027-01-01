import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, cx, openContextMenu } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { getGuild, useRelationship, useRelationshipStore, useUser } from "@/stores";
import { restrictedRequest } from "@/stores/requests";
import { useRequestPreview } from "@/stores/requestPreviews";
import { useUserStore } from "@/stores/user";
import { avatarDecorationURL, displayName, guildIconURL, shortMessageAge, userAvatarURL } from "@/utils";
import { InlinePreviewIcon, useInlinePreview } from "@/views/chat/message/inlinePreview";
import { messageRestriction } from "@/views/chat/restrictions";
import { guildAcronym } from "@/views/guilds/ordering";
import { UserContextMenu } from "@/views/profile";
import { useUserProfile } from "@/views/profile/profileStore";

function MutualGuilds({ user }: { user: User }) {
  const { profile } = useUserProfile(user.id, null, { bot: user.bot });
  const shared = profile?.mutual_guilds;
  if (!shared?.length) return t("jpY0X5");
  return <>{shared.slice(0, 3).map(({ id }) => {
    const guild = getGuild(id);
    if (!guild) return null;
    const src = guildIconURL(guild, 32, false);
    return <span className="request-guild" key={id} title={guild.name}>
      {src ? <img src={src} width={16} height={16} alt="" /> : guildAcronym(guild.name).slice(0, 2)}
    </span>;
  })}{t("eE3oep", { count: shared.length })}</>;
}

function Summary({ channel }: { channel: Channel }) {
  const preview = useRequestPreview(channel);
  const message = preview === "failed" ? null : preview;
  const reason = useRelationshipStore(() => message ? messageRestriction(message) : null);
  const { body, leading, trailing } = useInlinePreview(message, channel, reason, "thread");
  if (preview === "failed") return t("BZHld2");
  if (!message) return preview === null ? t("0KfDxM") : null;
  if (reason === "blocked" || reason === "ignored") return t(reason === "blocked" ? "WPe+xL" : "uxrh1O");
  return <><InlinePreviewIcon icon={leading} className="request-summary-icon" />
    <span className="request-snippet" inert>{body}</span>
    <InlinePreviewIcon icon={trailing} className="request-summary-icon" /></>;
}

export function useRequester(channel: Channel) {
  const recipient = channel.recipients?.[0];
  const id = channel.recipient_ids?.[0] ?? recipient?.id;
  const user = useUser(id) ?? recipient;
  const name = displayName(user, null, useRelationship(id ?? ""));
  return { user, name };
}

interface RowProps {
  channel: Channel;
  selected: boolean;
  onOpen(): void;
  children: ReactNode;
}

export function RequestRow({ channel, selected, onOpen, children }: RowProps) {
  const { user, name } = useRequester(channel);
  const restricted = useUserStore(() => restrictedRequest(channel));
  const [active, setActive] = useState(false);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "730px 0px" });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  return <section ref={ref} className={cx("request-row", selected && "is-selected", menu && "has-menu")} aria-label={name}
    onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)}
    onContextMenu={(event) => {
      if (!user) return;
      setMenu(true);
      openContextMenu(event, (close) => <UserContextMenu user={user} onClose={() => { setMenu(false); close(); }} />);
    }}>
    <button className="request-open wc-focus-ring" type="button" aria-label={`${t("fnduP5")}: ${name}`}
      aria-expanded={selected} onClick={onOpen}>
      {user && <Avatar size={40} src={userAvatarURL(user, active, 96)} decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, 96, active)} />}
      <span className="request-identity">
        <span className="request-name"><strong>{name}</strong>{user && <span>@{user.username}</span>}
          {channel.last_message_id && <time>{shortMessageAge(channel.last_message_id)}</time>}
        </span>
        {visible && <span className="request-detail">
          <span className="request-mutual">{user && <MutualGuilds user={user} />}</span>
          <span className="request-summary">{restricted ? t("fnduP5") : <Summary channel={channel} />}</span>
        </span>}
      </span>
    </button>
    {children}
  </section>;
}
