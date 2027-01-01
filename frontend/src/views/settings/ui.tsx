import { Children, Fragment, isValidElement, useContext, type ComponentType, type ReactNode } from "react";
import { RowQuery, useSettingVisible, VisibleCategories } from "./search";
import { t } from "@/i18n";
import { FEEDBACK_LABELS } from "@/components/common/Notice";
import { Button, Field, RadioGroup, Scroller, Select, Slider, Switch, Text, Heading, useFieldIds, useSettledChange, cx, type ButtonVariant, type RadioOption, type SelectOption } from "@/components/common";
import { ChevronLargeRightIcon, ChevronLargeUpIcon, CircleErrorIcon, CircleInformationIcon, WarningIcon, XSmallIcon, type IconProps } from "@/icons";
import "./ui.css";

export function Panel({ children, decoration, sticky = false }: { children: ReactNode; decoration?: ReactNode; sticky?: boolean }) {
  const items = Children.toArray(children);
  return (
    <Scroller type="auto" className="settingsPanelScroller" data-settings-panel-scroller="">
      <div className="settingsPanel">
        <div className="settingsCategories">
          {decoration != null && <div className={cx("settingsDecoration", sticky && "sticky")}>{decoration}</div>}
          {items.map((c, i) => (
            <Fragment key={isValidElement(c) ? c.key : i}>
              {c}
              {i !== items.length - 1 && <div className="settingsDivider settingsCategoryDivider" role="separator" />}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="settingsBottomMarker" data-panel-bottom="" />
    </Scroller>
  );
}

export interface CategoryProps {
  id?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  decoration?: ReactNode;
  children?: ReactNode;
}

export function Category({ id, title, subtitle, badge, decoration, children }: CategoryProps) {
  const visible = useContext(VisibleCategories);
  const category = visible?.find((item) => item.id === id);
  if (visible && id && !category) return null;
  return (
    <RowQuery value={category?.rowQuery ?? ""}>
      {title != null && (
        <div className="settingsCategoryHeader" data-settings-category-key={id}>
          <div className="settingsCategoryHeading">
            <div className="settingsCategoryTitleRow">
              <Heading variant="heading-xl/medium" color="text-strong">
                {title}
              </Heading>
              {badge}
            </div>
            {subtitle != null && (
              <Text variant="body-sm/normal" color="text-subtle">
                {subtitle}
              </Text>
            )}
          </div>
          {decoration}
        </div>
      )}
      <div className="settingsStack" data-settings-category-key={title == null ? id : undefined}>{children}</div>
    </RowQuery>
  );
}

export function SettingRow({ title, children }: { title?: ReactNode; children: ReactNode }) {
  if (!useSettingVisible(title)) return null;
  return <div className="baseSettingWrapper">{children}</div>;
}

export interface ToggleSettingProps {
  title: ReactNode;
  subtitle?: ReactNode;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  badge?: ReactNode;
  notice?: ReactNode;
  hasIcon?: boolean;
}

export function ToggleSetting({ title, subtitle, value, onChange, disabled, badge, notice, hasIcon }: ToggleSettingProps) {
  const ids = useFieldIds();
  return (
    <SettingRow title={title}>
      <Field ids={ids} label={badge ? <span className="settingsBadgedLabel">{title}{badge}</span> : title} description={subtitle} disabled={disabled} layout="horizontal" className="settingsToggle">
        <Switch id={ids.controlId} checked={value} onChange={onChange} disabled={disabled} className={hasIcon ? "switch-icons-enabled" : undefined}
          aria-labelledby={ids.labelId} aria-describedby={subtitle != null ? ids.descriptionId : undefined} />
      </Field>
      {notice}
    </SettingRow>
  );
}

export interface SelectSettingProps<V extends string> {
  title: ReactNode;
  subtitle?: ReactNode;
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
}

export function SelectSetting<V extends string>({ title, subtitle, value, options, onChange, disabled }: SelectSettingProps<V>) {
  const ids = useFieldIds();
  return (
    <SettingRow title={title}>
      <Field ids={ids} label={title} description={subtitle} disabled={disabled} layout="horizontal" className="settingsSelect">
        <Select options={options} value={value} onChange={onChange} disabled={disabled} fullWidth aria-labelledby={ids.labelId} />
      </Field>
    </SettingRow>
  );
}

export interface RadioSettingProps<V extends string> {
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: ReactNode;
  value: V;
  options: RadioOption<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
}

export function RadioSetting<V extends string>({ title, badge, subtitle, value, options, onChange, disabled }: RadioSettingProps<V>) {
  const ids = useFieldIds();
  return (
    <SettingRow title={title}>
      <Field ids={ids} label={badge ? <span className="settingsBadgedLabel">{title}{badge}</span> : title} description={subtitle} disabled={disabled}>
        <RadioGroup options={options} value={value} onChange={onChange} disabled={disabled} aria-labelledby={ids.labelId} />
      </Field>
    </SettingRow>
  );
}

export interface SliderSettingProps {
  title: ReactNode;
  subtitle?: ReactNode;
  value: number;
  markers: readonly number[];
  defaultValue?: number;
  onChange: (value: number) => void;
  settle?: number;
  format: (value: number) => string;
  formatMarker?: (value: number) => string | undefined;
  disabled?: boolean;
}

export function SliderSetting({ title, subtitle, value, markers, defaultValue, onChange, settle, format, formatMarker = format, disabled }: SliderSettingProps) {
  const ids = useFieldIds();
  const settled = useSettledChange(value, onChange, settle);
  const slider = settle == null ? { value, onChange } : settled;
  return (
    <SettingRow title={title}>
      <Field ids={ids} label={title} description={subtitle} disabled={disabled}>
        <Slider {...slider} id={ids.controlId} min={markers[0]} max={markers[markers.length - 1]} marks={markers.map((marker) => ({ value: marker, label: formatMarker(marker) }))}
          snapToMarks defaultMark={defaultValue} formatValue={format} disabled={disabled} aria-labelledby={ids.labelId} aria-describedby={subtitle != null ? ids.descriptionId : undefined} />
      </Field>
    </SettingRow>
  );
}

export function FieldSet({ title, subtitle, compact = false, children }: { title?: ReactNode; subtitle?: ReactNode; compact?: boolean; children: ReactNode }) {
  return (
    <fieldset className="settingsFieldSet">
      {title != null && (
        <Text tag="legend" variant="body-md/semibold" color="text-strong" className={cx("settingsFieldSetTitle", subtitle != null && "withSubtitle")}>
          {title}
        </Text>
      )}
      {subtitle != null && (
        <Text variant="body-sm/normal" color="text-default">
          {subtitle}
        </Text>
      )}
      <div className={cx("settingsFieldSetBody", compact && "compact")} style={{ paddingTop: title != null ? 16 : 0 }}>
        {children}
      </div>
    </fieldset>
  );
}

export function LabeledSection({ label, description, children }: { label: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="settingsLabeledSection">
      <Text tag="legend" variant="body-lg/medium" color="text-strong">{label}</Text>
      {description != null && <Text variant="body-sm/normal" color="text-default" className="settingsLabeledDescription">{description}</Text>}
      {children}
    </fieldset>
  );
}

export function RelatedSettings({ children }: { children: ReactNode }) {
  return (
    <div className="settingsRelated">
      <Heading variant="heading-sm/semibold" color="text-muted" className="settingsRelatedTitle">{t("rPREPG")}</Heading>
      {children}
    </div>
  );
}

export function IconDecoration({ icon: Icon, color = "currentColor", background }: { icon: ComponentType<IconProps>; color?: string; background?: string }) {
  return <span className="settingsIconDecoration" style={{ background }}><Icon size="md" color={color} /></span>;
}

export function Accordion({ title, subtitle, expanded, onToggle, divider = false, children }: {
  title: string; subtitle?: ReactNode; expanded: boolean; onToggle(expanded: boolean): void; divider?: boolean; children: ReactNode;
}) {
  return (
    <div className={cx("settingsAccordion", expanded && "expanded")}>
      {divider && <div className="settingsDivider settingsAccordionDivider" role="separator" />}
      <ControlItem title={title} aria-label={title} aria-expanded={expanded} description={expanded ? undefined : subtitle} onClick={() => onToggle(!expanded)}
        trailing={<span className="settingsAccordionTrigger"><ChevronLargeUpIcon size="md" color="var(--icon-strong)" /></span>} />
      <div className="settingsAccordionPanel" inert={!expanded}>
        <div className="settingsAccordionContent"><div>{children}</div></div>
      </div>
    </div>
  );
}

export interface ControlItemProps {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  role?: string;
  "aria-label"?: string;
  "aria-expanded"?: boolean;
}

export function ControlItem({ title, description, badge, leading, trailing, onClick, role, "aria-label": ariaLabel, "aria-expanded": expanded }: ControlItemProps) {
  if (!useSettingVisible(title)) return null;
  const body = (
    <>
      {leading != null && <div className="baseControlItemLeadingElement">{leading}</div>}
      <div className="baseControlItemContent">
        <div className="baseControlItemTitle">
          <Heading variant="heading-sm/medium" color="text-strong" level={3}>
            {title}
          </Heading>
          {badge}
        </div>
        {description != null && (
          <Text variant="body-sm/normal" color="text-subtle">
            {description}
          </Text>
        )}
      </div>
      {trailing != null && <div className="baseControlItemTrailingElement">{trailing}</div>}
    </>
  );
  if (onClick == null) return <div className="baseControlItem">{body}</div>;
  return (
    <div
      className="baseControlItem clickable"
      role={role ?? "button"}
      tabIndex={0}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {body}
    </div>
  );
}

export interface ButtonSettingProps {
  title: ReactNode;
  subtitle?: ReactNode;
  label: string;
  onClick: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  trailingText?: ReactNode;
  "aria-label"?: string;
}

export function ButtonSetting({ title, subtitle, label, onClick, variant = "secondary", disabled, trailingText, "aria-label": ariaLabel }: ButtonSettingProps) {
  return (
    <ControlItem
      title={title}
      description={subtitle}
      trailing={
        <div className="settingsTrailingRow">
          {trailingText != null && <Text variant="body-md/medium">{trailingText}</Text>}
          <Button variant={variant} aria-label={ariaLabel} onClick={onClick} disabled={disabled}>
            {label}
          </Button>
        </div>
      }
    />
  );
}

export function NavigatorSetting({ title, subtitle, icon, iconColor, iconBackground, trailing, trailingText, onClick }: {
  title: ReactNode; subtitle?: ReactNode; icon?: ComponentType<IconProps>; iconColor?: string; iconBackground?: string; trailing?: ReactNode; trailingText?: string; onClick: () => void;
}) {
  return (
    <ControlItem
      role="link"
      title={title}
      description={subtitle}
      leading={icon != null ? <IconDecoration icon={icon} color={iconColor} background={iconBackground} /> : undefined}
      trailing={<div className="settingsNavigatorTrailing">
        {trailing}
        {trailingText && <Text variant="body-md/medium">{trailingText}</Text>}
        <ChevronLargeRightIcon size="md" color="var(--interactive-icon-default)" />
      </div>}
      onClick={onClick}
    />
  );
}

export function Card({ header, children }: { header?: ReactNode; children?: ReactNode }) {
  const hasBody = Children.count(children) > 0;
  return (
    <div className="settingsCard">
      {header != null && <div className={cx("settingsCardHeader", !hasBody && "solo")}>{header}</div>}
      {hasBody && <div className="settingsCardBody">{children}</div>}
    </div>
  );
}

export function Divider() {
  return <div className="settingsDivider" role="separator" />;
}

interface NoticeAction { text: string; disabled?: boolean; onClick(): void }

const NOTICE_ICONS = { info: CircleInformationIcon, warning: WarningIcon, critical: CircleErrorIcon };

export function InlineNotice({ type = "info", title, action, trailing, role = type === "warning" ? "status" : "note", onDismiss, children }: {
  type?: "info" | "warning" | "critical"; title?: ReactNode; action?: NoticeAction; trailing?: ReactNode; role?: "status" | "note" | "alert"; onDismiss?(): void; children: ReactNode;
}) {
  const Icon = NOTICE_ICONS[type];
  return <div className="settingsInlineNotice" role={role}>
    <div className="settingsInlineNoticeBody" data-type={type}>
      <div className="settingsInlineNoticeCopy">
        <Icon size="xs" color={`var(--icon-feedback-${type})`} role="img" aria-label={t(FEEDBACK_LABELS[type])} />
        <div className="settingsInlineNoticeText">
          {title != null && <Text variant="body-sm/semibold" color="text-strong">{title}</Text>}
          <Text variant="body-sm/normal" color="text-strong">{children}</Text>
        </div>
      </div>
      {action && <Button size="small" variant="secondary" disabled={action.disabled} onClick={action.onClick}>{action.text}</Button>}
      {trailing}
      {onDismiss && <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={onDismiss} />}
    </div>
  </div>;
}

export function SettingsSection({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="settingsSectionBlock">
      <div className="settingsSectionBlockHeader">
        <Text tag="h3" variant="body-md/medium" color="text-strong">{title}</Text>
        {description != null && <Text variant="body-sm/normal" color="text-default">{description}</Text>}
      </div>
      {children}
    </div>
  );
}

export interface StackedIcon { node: ReactNode; squircle?: boolean }

export function StackedIcons({ front, back }: { front: StackedIcon; back?: StackedIcon }) {
  return (
    <div className="settingsStackedIcons" aria-hidden>
      {back && <div className={cx("settingsStackedIcon back", back.squircle && "squircle")}>{back.node}</div>}
      <div className={cx("settingsStackedIcon front", front.squircle && "squircle")}>{front.node}</div>
    </div>
  );
}

export function UnsupportedNotice({ children }: { children: ReactNode }) {
  return (
    <div className="settingsNotice" role="note">
      <Text variant="body-sm/normal" color="text-default">
        {children}
      </Text>
    </div>
  );
}
