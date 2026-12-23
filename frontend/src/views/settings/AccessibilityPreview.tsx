import { useState, type ReactNode } from "react";
import { Avatar, Button, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { Markdown, parseMessage } from "@/markdown";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { timestampPresentation } from "@/views/chat/message/presentation";
import { StyledName } from "@/views/profile/StyledName";
import { displayCompactAvatars, isCompact, renderReactions, useUserSetting } from "@/stores/userSettings";
import { useCurrentUser } from "@/stores/user";
import { displayAvatarURL, displayName } from "@/utils";
import { defaultAvatarURL } from "@/utils/cdn";
import { useLocalPrefs } from "./prefs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import "@/views/chat/message/message.css";
import "@/views/chat/accessories/reactions.css";
import "./accessibilityPreview.css";

const statuses = [["idle", "2"], ["dnd", "3"], ["online", "4"]] as const;
// myoo-ignore: emoji-in-code (Discord's text)
const reactions = [{ name: "🥀", count: 3, me: true }, { name: "🪤", count: 1, me: false }];
const roleColor = "#dd80f4";

function PreviewMessage({ content, sent, children }: { content: string; sent: string; children?: ReactNode }) {
  const user = useCurrentUser();
  const compact = useUserSetting(isCompact);
  const avatar = useUserSetting(() => !isCompact() || displayCompactAvatars());
  const hidden = useStreamerMode(hidePersonalInformation);
  const roleStyle = useLocalPrefs((s) => s.roleStyle);
  const desaturate = useLocalPrefs((s) => s.desaturateUserColors);
  if (!user) return null;
  const name = hidden && !user.global_name ? t("5fWB8U") : displayName(user);
  const { text, widthClass } = timestampPresentation(sent, compact, false);
  const time = <span className={cx("timestamp", compact ? widthClass : "timestampInline")}><time dateTime={sent}>{text}</time></span>;
  return <li className={cx("chatMessage messagePreview", compact ? "compact" : "cozy")}>
    {avatar && <img className={cx("avatar", compact && "compactAvatar")} src={displayAvatarURL(user, undefined, null, false, compact ? 32 : 80)} alt="" draggable={false} />}
    <h3 className="header">
      {compact && time}
      <span className="headerText">
        <span className="username" style={{ color: roleStyle === "username" ? roleColor : undefined, filter: desaturate ? "saturate(0)" : undefined }}>
          {roleStyle === "dot" && <span className="roleDot" style={{ backgroundColor: roleColor }} />}
          <StyledName name={name} styles={user.display_name_styles} />
        </span>
      </span>
      {compact ? ": " : time}
    </h3>
    <div className="messageContent markup"><Markdown nodes={parseMessage(content)} /></div>
    {children}
  </li>;
}

export function AccessibilityPreview() {
  const showReactions = useUserSetting(renderReactions);
  const compact = useUserSetting(isCompact);
  const spacing = useLocalPrefs((s) => s.messageGroupSpacing) ?? (compact ? 0 : 16);
  const [sent] = useState(() => new Date().toISOString());
  return <section aria-label={t("RC22qg")}>
    <Text tag="h2" variant="body-md/medium" color="text-muted" className="accessibilityPreviewTitle">{t("RC22qg")}</Text>
    <div className="accessibilityPreview scroller-thin">
      <ol style={{ gap: spacing }} aria-label={t("xfjsEV")}>
        <PreviewMessage content={t("BknJRT")} sent={sent}>
          {showReactions && <div className="chatAccessories"><div className="reactions">{reactions.map(({ name, count, me }) =>
            <span key={name} className={cx("reaction", me && "reactionMe")}><span className="reactionInner">
              <AccessoryEmoji emoji={{ id: null, name }} /><span className="reactionCount">{count}</span>
            </span></span>)}</div></div>}
        </PreviewMessage>
        <PreviewMessage content={t("4rDfgM", { link: "https://discord.com/accessibility" })} sent={sent} />
      </ol>
      <div className="accessibilityPreviewSide">
        <div>{statuses.map(([status, discriminator]) => <Avatar key={status} size={32} status={status} device={status === "online" ? "mobile" : undefined}
          src={defaultAvatarURL(null, discriminator)} aria-label={t("VKE5TK")} />)}</div>
        <Button size="small">{t("2RHHgz")}</Button>
      </div>
    </div>
  </section>;
}
