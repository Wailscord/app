import { Anchor, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { getApplication, useApplications } from "@/stores/applications";
import { useGameFriendship } from "@/stores/relationship";
import { t, tx } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { BodySection } from "./BodySection";

const article = "https://support.discord.com/hc/articles/29667419799063";

export const isProvisional = (user: User) => ((user.public_flags ?? 0) & (1 << 23)) !== 0;

function Explanation({ user, variant }: { user: User; variant: "body-xs/normal" | "body-md/normal" }) {
  const { friends: [gameId] } = useGameFriendship(user.id);
  const game = useApplications(() => gameId ? getApplication(gameId)?.name : undefined);
  return <Text variant={variant}>{tx(game ? "rSUACb" : "q+N8L6", { applicationName: (_, key) => <strong key={key}>{game}</strong>, helpdeskArticle: article, $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>;
}

export function ProvisionalNotice({ user }: { user: User }) {
  return <div className="provisionalNotice">
    <div><Text variant="body-md/semibold">{t("Iyka0U")}</Text><CircleErrorIcon size="xs" color="var(--text-default)" /></div>
    <Explanation user={user} variant="body-md/normal" />
  </div>;
}

export function ProvisionalAccount({ user }: { user: User }) {
  if (!isProvisional(user)) return null;
  return <div className="up-overlay up-card"><BodySection title={t("Iyka0U")} surface="sidebar" icon={<CircleErrorIcon size="xxs" color="currentColor" />}>
    <Explanation user={user} variant="body-xs/normal" />
  </BodySection></div>;
}
