import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Avatar, Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { avatarDecorationURL, displayAvatarURL, userName, userTag } from "@/utils";
import type { User } from "@/discord/types";

export const FAMILY_HELP = "https://support.discord.com/hc/articles/14155060633623";
export const PARENT_HELP = "https://support.discord.com/hc/articles/14155043715735";

export function useMountedFamilyPanel() {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return () => mounted.current;
}

export function FamilyError({ retry, children }: { retry?: () => void; children?: ReactNode }) {
  return <div className="familyError" role="alert"><Text color="text-feedback-critical">{children ?? t("Wu8BK2")}</Text>{retry && <Button variant="secondary" onClick={retry}>{t("7NqTJn")}</Button>}</div>;
}
export function FamilyAvatar({ user, size, animate = false }: { user: User; size: 40 | 48; animate?: boolean }) {
  return <Avatar size={size} aria-label={t("kFj4h1", { name: user.username })} src={displayAvatarURL(user, undefined, undefined, animate, size * 2)}
    decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, size * 2, animate)} />;
}
export function FamilyName({ user }: { user: User }) {
  return <Text tag="span" variant="body-md/medium" color="text-strong" className="familyName">
    {userName(user)}<span>{`\u00a0(@${userTag(user)})`}</span>
  </Text>;
}
