import { Clickable, ContextMenu, Heading, Text, cx, openContextMenu } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { can, getGuild } from "@/stores";
import type { MemberActions } from "@/stores/actions/memberActions";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { boostFields, saveBoostPerks } from "@/stores/actions/serverBoostPerks";
import { Permissions } from "@/utils/permissions";
import { settingError } from "@/views/settings/prefs";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import "./sidebarProgress.css";

export function GuideProgress({ guildId, actions }: { guildId: string; actions: MemberActions }) {
  const total = actions.steps.length;
  const done = actions.steps.filter(({ channelId }) => actions.completed.has(channelId)).length;
  const number = (children: React.ReactNode, key: string) => <Text key={key} tag="span" variant="body-xs/semibold" color="text-default">{children}</Text>;
  return <li>
    <Clickable role="button" className="guideProgress" onClick={() => navigate(channelPath(guildId, "@home"))}>
      <span className="guideProgress-row">
        <Heading variant="heading-xs/semibold">{t("SnrR3x")}</Heading>
        <Text tag="span" variant="body-xs/medium" color="text-muted" className="guideProgress-count">
          {tx("eqZ1lW", { completed: done, total, numberHook: number })}<ChevronSmallRightIcon size="xs" color="currentColor" />
        </Text>
      </span>
      <span className="guideProgress-track"><span style={{ width: `${Math.min(100, done / total * 100 + 3)}%` }} /></span>
    </Clickable>
    <div role="separator" className="guideProgress-divider" />
  </li>;
}

const LEVEL_3 = 14;
const PERKS = 19;

export function boostGoal(guild: Guild) {
  return (guild.features.includes("PREMIUM_TIER_3_OVERRIDE") ? 0 : LEVEL_3) + PERKS;
}

function ProgressBarMenu({ guild, onClose }: { guild: Guild; onClose(): void }) {
  const allowed = () => can(Permissions.MANAGE_GUILD, getGuild(guild.id));
  function toggle() {
    const patch = { premium_progress_bar_enabled: !guild.premium_progress_bar_enabled };
    void saveBoostPerks(privatePanelSession(allowed), guild.id, { before: boostFields(guild), patch }).catch(settingError);
  }
  return <ContextMenu aria-label={t("m85s/h")} onClose={onClose} items={[{ type: "checkbox", id: "progress-bar-enabled", label: t("0CJWP2"),
    checked: guild.premium_progress_bar_enabled === true, disabled: !allowed(), action: toggle }]} />;
}

export function BoostProgress({ guild, alone }: { guild: Guild; alone: boolean }) {
  const count = guild.premium_subscription_count ?? 0;
  const goal = boostGoal(guild);
  const percent = Math.min(count / goal * 100, 100);
  return <li>
    <Clickable role="button" className={cx("boostProgress", !alone && "boostProgress-margin")} onClick={() => openBoostPerks(guild.id)}
      onContextMenu={(event) => openContextMenu(event, (close) => <ProgressBarMenu guild={guild} onClose={close} />)}>
      <span className="boostProgress-track">
        <span className={cx("boostProgress-fill", percent <= 5 && "boostProgress-low")} style={{ width: `calc(${percent}% - 4px)` }} />
        <span className="boostProgress-text body-xs/semibold">
          <span>{t("NI6Ihe")}{count >= goal && " \u{1F389}"}</span>
          <span className="boostProgress-count">{count >= goal ? t("Ehpq+7", { appliedBoostCount: count }) : t("/rbPDs", { appliedBoostCount: count, maxBoostCount: goal })}
            <ChevronSmallRightIcon size="custom" width={12} height={12} /></span>
        </span>
      </span>
    </Clickable>
  </li>;
}
