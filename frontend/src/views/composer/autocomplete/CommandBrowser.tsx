import { useState } from "react";
import { Text, Tooltip, cx } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { AppsIcon, ClockIcon, SlashBoxIcon } from "@/icons";
import { t } from "@/i18n";
import { applicationIconURL } from "@/utils/cdn";
import type { SlashCommand } from "./commands";
import "./commandBrowser.css";

export interface CommandSection {
  id: string;
  name: string;
  app?: DirectoryApplication;
  commands: SlashCommand[];
}

const BUILTIN = "-1";

function SectionIcon({ id, app, size }: { id: string; app?: DirectoryApplication; size: number }) {
  if (id === BUILTIN) return <SlashBoxIcon className="commandSectionIcon" color="currentColor" size="custom" width={size} height={size} />;
  if (id === "frecency") return <ClockIcon className="commandSectionIcon" color="currentColor" size="custom" width={size} height={size} />;
  return app?.icon ? <img className="commandAppIcon" src={applicationIconURL(app.id, app.icon, 64)} width={size} height={size} alt="" />
    : <AppsIcon className="commandSectionIcon" color="currentColor" size="custom" width={size} height={size} />;
}

function CommandOptions({ command }: { command: SlashCommand }) {
  const names = command.options.map((option) => ({ name: option.name_localized ?? option.name, required: option.required }));
  const optional = names.filter(({ required }) => !required);
  return <span className="commandOptions">
    {names.filter(({ required }) => required).map(({ name }) => <Text tag="span" key={name} variant="body-sm/normal" color="text-strong" className="commandOption">{name}</Text>)}
    {optional.length > 0 && <Tooltip delay={200} labelChild={false} text={<div className="commandOptionalNames">{optional.map(({ name }) => <Text key={name} variant="body-sm/normal">{name}</Text>)}</div>}>
      <span className="commandOptional"><Text tag="span" variant="body-sm/normal" color="text-muted">{t("0mI72g", { count: String(optional.length) })}</Text></span>
    </Tooltip>}
  </span>;
}

export function CommandContent({ command, app, source }: { command: SlashCommand; app?: DirectoryApplication; source: boolean }) {
  const { application_id: id } = command.root;
  return <div className="commandRow">
    {source && <span className="commandRowIcon"><SectionIcon id={id} app={app} size={32} /></span>}
    <div className="commandRowInfo">
      <div className="commandRowUsage">
        <Text variant="body-md/normal" color="interactive-text-active" className="commandRowTitle">/{command.displayName}</Text>
        <CommandOptions command={command} />
      </div>
      <Text variant="body-xs/normal" color="interactive-text-default" className="commandRowDescription">{command.description}</Text>
    </div>
    <Text variant="body-xs/normal" color="interactive-text-default" className="commandRowSource">{app?.name}</Text>
  </div>;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

function CommandPlaceholder({ image }: { image?: boolean }) {
  const [usage] = useState(() => between(60, 120));
  const [description] = useState(() => between(200, 600));
  const [source] = useState(() => between(45, 90));
  return <div className="commandPlaceholder">
    {image && <div className="commandPlaceholderImage" />}
    <div className="commandRowInfo">
      <div className="commandPlaceholderUsage" style={{ maxWidth: usage }} />
      <div className="commandPlaceholderDescription" style={{ maxWidth: description }} />
    </div>
    <div className="commandPlaceholderSource" style={{ width: source }} />
  </div>;
}

export function CommandPlaceholders({ count, image }: { count: number; image?: boolean }) {
  return <div aria-hidden>{Array.from({ length: count }, (_, i) => <CommandPlaceholder key={i} image={image} />)}</div>;
}

export function CommandSectionHeader({ section }: { section: CommandSection }) {
  return <div className="commandSectionHeader">
    <SectionIcon id={section.id} app={section.app} size={16} />
    <Text tag="span" variant="body-sm/semibold" color="none" lineClamp={1}>{section.name}</Text>
  </div>;
}

export function CommandRail({ all, filter, onFilter }: { all: CommandSection[]; filter?: string; onFilter(id?: string): void }) {
  return <div className="commandRail scroller-base scroller-none">
    {all.map((section) => <div key={section.id} className={cx("commandRailItem", section.id === BUILTIN && all.length > 1 && "commandRailBuiltin")}>
      <Tooltip text={section.name} position="right">
        <button type="button" aria-label={section.name} aria-pressed={section.id === filter} className="commandRailButton"
          onClick={() => onFilter(section.id === filter || section.id === "frecency" ? undefined : section.id)}>
          <SectionIcon id={section.id} app={section.app} size={section.id === BUILTIN || section.id === "frecency" ? 24 : 32} />
        </button>
      </Tooltip>
    </div>)}
  </div>;
}
