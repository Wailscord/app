import { cx, Text } from "@/components/common";
import { useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import type { ExpressionView } from "./ExpressionPicker";
import { AddExpression, PickerOptions } from "./PickerActions";
import { usePickerRedesign } from "./pickerRedesign";

interface Props {
  view: ExpressionView;
  sounds: boolean;
  guildId: string | null | undefined;
  onChange(view: ExpressionView): void;
  onClose(): void;
}

interface Tab {
  view: ExpressionView;
  label: string;
}

function Tabs({ tabs, view, redesign, onChange }: Pick<Props, "view" | "onChange"> & { tabs: Tab[]; redesign: boolean }) {
  return <div className="navList" role="tablist" aria-label={t("2j4Vgd")}>
    {tabs.map((tab) => {
      const active = view === tab.view;
      return <button key={tab.view} type="button" role="tab" aria-selected={active} aria-controls={active ? `${tab.view}-picker-tab-panel` : undefined}
        className={cx("navItem navButton", active && "navButtonActive")} onClick={() => { if (!active) onChange(tab.view); }}>
        {redesign ? <Text tag="span" variant={active ? "body-md/semibold" : "body-md/medium"} color="none">{tab.label}</Text> : tab.label}
      </button>;
    })}
  </div>;
}

export function PickerTabs({ view, sounds, guildId, onChange, onClose }: Props) {
  const redesign = usePickerRedesign().enabled;
  const extra = useContributions((state) => state.pickerTabs);
  const gif: Tab = { view: "gif", label: t("6gUTsS") };
  const sticker: Tab = { view: "sticker", label: t("nf1s3u") };
  const emoji: Tab = { view: "emoji", label: t("Xu3wE3") };
  const tabs = redesign ? [emoji, sticker, gif] : [gif, sticker, emoji];
  if (sounds) tabs.push({ view: "soundmoji", label: t(redesign ? "BYt55g" : "EHlAMc") });
  return <nav className="expressionNav">
    <Tabs tabs={[...tabs, ...extra]} view={view} redesign={redesign} onChange={onChange} />
    {redesign && <div className="navActions">
      {(view === "emoji" || view === "sticker") && <PickerOptions sort tones={view === "emoji"} />}
      {guildId && <AddExpression guildId={guildId} close={onClose} />}
    </div>}
  </nav>;
}
