import { Spinner, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { OrbsIcon } from "@/icons";
import { useQuestStore } from "@/stores/quests";
import { questRewards, type Quest } from "./data";
import { QuestBranding, QuestRewardTile } from "./QuestParts";
import { questTitle } from "./instructions";
import { openReward } from "./rewards";
import { Reward } from "./state";

function ClaimedCard({ quest }: { quest: Quest }) {
  const reward = questRewards(quest)[quest.user_status?.claimed_tier ?? 0], count = quest.user_status?.orb_quantity_claimed;
  if (!reward) return null;
  const name = reward.type === Reward.Orbs && count != null ? t("nLXlh+", { orbAmount: count }) : reward.messages.name;
  const claimedDate = new Intl.DateTimeFormat(getLocale(), { month: "numeric", day: "numeric" }).format(new Date(quest.user_status?.claimed_at ?? 0));
  return <button className="quest-trophy wc-focus-ring" onClick={() => openReward(quest)}>
    <QuestRewardTile quest={quest} size={330} playing={false} />
    <span className="quest-trophy-shade" />
    <span className="quest-trophy-logo"><QuestBranding quest={quest} /></span>
    <span className="quest-trophy-details"><Text variant="heading-sm/semibold" color="text-overlay-light">{questTitle(quest)}</Text>
      <Text variant="body-sm/medium" color="text-overlay-light">{t("kXVcV+", { reward: name, claimedDate })}</Text></span>
  </button>;
}
export function ClaimedQuests({ quests, onShowAll }: { quests: Quest[]; onShowAll: () => void }) {
  const loaded = useQuestStore((state) => state.loaded);
  if (!loaded) return <div className="quest-loading"><Spinner /></div>;
  if (!quests.length) return <div className="quest-empty"><OrbsIcon size="custom" width={96} height={96} aria-hidden />
    <Text variant="body-md/normal" color="text-subtle">{tx("Pv8u2u", { $link: (children, key) => <button key={key} className="anchor anchorUnderlineOnHover" onClick={onShowAll}>{children}</button> })}</Text></div>;
  return <div className="quest-trophies">{quests.map((quest) => <ClaimedCard key={quest.id} quest={quest} />)}</div>;
}
