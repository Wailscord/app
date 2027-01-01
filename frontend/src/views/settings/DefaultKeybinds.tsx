import { KeyCombo, Text } from "@/components/common";
import { t } from "@/i18n";
import { useChannelTabs } from "@/router/channelTabs";
import { useSettingVisible } from "./search";
import { shortcutGroups } from "./shortcutGroups";
import { Category, LabeledSection } from "./ui";

function ShortcutRow({ label, shortcuts }: { label: string; shortcuts: readonly string[] }) {
  if (!useSettingVisible(label)) return null;
  return <div className="defaultKeybind">
    <Text variant="body-md/normal">{label}</Text>
    <div className="defaultKeybindShortcuts">{shortcuts.map((shortcut) => <KeyCombo key={shortcut} shortcut={shortcut} />)}</div>
  </div>;
}

export function DefaultKeybinds() {
  const tabs = useChannelTabs((s) => !!s.treatment);
  return <Category title={t("Lz5KHI")} id="default-keybinds">
    <div className="defaultKeybinds">
      <div className="defaultKeybindGroup"><ShortcutRow label={t("sMWLBj")} shortcuts={["mod+/"]} /></div>
      {shortcutGroups(tabs).map(({ title, description, rows }) => <LabeledSection key={title} label={t(title)} description={description && t(description)}>
        <div className="defaultKeybindGroup">{rows.map(({ label, shortcuts }) => <ShortcutRow key={label} label={t(label)} shortcuts={shortcuts} />)}</div>
      </LabeledSection>)}
    </div>
  </Category>;
}
