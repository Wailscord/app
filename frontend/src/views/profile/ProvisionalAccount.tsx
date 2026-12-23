import { Anchor, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { getApplication, useApplications } from "@/stores/applications";
import { useGameFriendship } from "@/stores/relationship";
import { t, tx } from "@/i18n";
import { CircleErrorIcon } from "@/icons";

const article = "https://support.discord.com/hc/articles/29667419799063";

export function ProvisionalAccount({ user }: { user: User }) {
  const { friends: [gameId] } = useGameFriendship(user.id);
  const game = useApplications(() => gameId ? getApplication(gameId)?.name : undefined);
  if (((user.public_flags ?? 0) & (1 << 23)) === 0) return null;
  return <section className="up-provisional">
    <Text variant="body-sm/semibold" color="text-strong"><CircleErrorIcon size="xs" />{t("Iyka0U")}</Text>
    <Text variant="body-xs/normal">{tx(game ? "rSUACb" : "q+N8L6", { applicationName: (_, key) => <strong key={key}>{game}</strong>, helpdeskArticle: article, $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
  </section>;
}
