import { Children, Fragment, isValidElement, useContext, type ComponentType, type ReactNode } from "react";
import { RowQuery, useSettingVisible, VisibleCategories } from "./search";
import { t } from "@/i18n";
import { FEEDBACK_LABELS } from "@/components/common/Notice";
import { Button, Field, RadioGroup, Scroller, Select, Slider, Switch, Text, Heading, useFieldIds, useSettledChange, cx, type ButtonVariant, type RadioOption, type SelectOption } from "@/components/common";
import { ChevronLargeRightIcon, CircleInformationIcon, WarningIcon, type IconProps } from "@/icons";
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
  children?: ReactNode;
}

export function Category({ id, title, subtitle, badge, children }: CategoryProps) {
  const visible = useContext(VisibleCategories);
  const category = visible?.find((item) => item.id === id);
  if (visible && id && !category) return null;
  return (
    <RowQuery value={category?.rowQuery ?? ""}>
      {title != null && (
        <div className="settingsCategoryHeader" data-settings-category-key={id}>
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
      <Field ids={ids} label={badge ? <span className="settingsTitleBadge">{title}{badge}</span> : title} description={subtitle} disabled={disabled}>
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
  onChange: (value: number) => void;
  settle?: number;
  format: (value: number) => string;
  disabled?: boolean;
}

export function SliderSetting({ title, subtitle, value, markers, onChange, settle, format, disabled }: SliderSettingProps) {
  const ids = useFieldIds();
  const saved = Math.max(0, markers.findIndex((m) => m >= value));
  const change = (i: number) => onChange(markers[i] ?? value);
  const settled = useSettledChange(saved, change, settle);
  const slider = settle == null ? { value: saved, onChange: change } : settled;
  const index = slider.value;
  return (
    <SettingRow title={title}>
      <Field ids={ids} label={title} description={subtitle} disabled={disabled} trailingHelper={<Text variant="body-sm/medium" color="text-default">{format(markers[index] ?? value)}</Text>}>
        <Slider {...slider} min={0} max={markers.length - 1} step={1} disabled={disabled} aria-label={typeof title === "string" ? title : undefined} />
        <div className="settingsSliderMarkers" aria-hidden>
          {markers.map((m) => (
            <Text key={m} tag="span" variant="body-xs/normal" color={m === markers[index] ? "text-strong" : "text-muted"}>
              {format(m)}
            </Text>
          ))}
        </div>
      </Field>
    </SettingRow>
  );
}

export function FieldSet({ title, subtitle, children }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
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
      <div className="settingsFieldSetBody" style={{ paddingTop: title != null ? 16 : 0 }}>
        {children}
      </div>
    </fieldset>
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
          <Button variant={variant} size="small" aria-label={ariaLabel} onClick={onClick} disabled={disabled}>
            {label}
          </Button>
        </div>
      }
    />
  );
}

export function NavigatorSetting({ title, subtitle, icon: Icon, trailingText, onClick }: {
  title: ReactNode; subtitle?: ReactNode; icon?: ComponentType<IconProps>; trailingText?: string; onClick: () => void;
}) {
  return (
    <ControlItem
      role="link"
      title={title}
      description={subtitle}
      leading={Icon != null ? <span className="settingsIconDecoration"><Icon size="sm" color="currentColor" /></span> : undefined}
      trailing={<>{trailingText && <Text variant="body-md/medium">{trailingText}</Text>}<ChevronLargeRightIcon size="md" color="currentColor" /></>}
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

export function InlineNotice({ type = "info", action, children }: { type?: "info" | "warning"; action?: { text: string; onClick(): void }; children: ReactNode }) {
  const Icon = type === "info" ? CircleInformationIcon : WarningIcon;
  return <div className="settingsInlineNotice" data-type={type} role={type === "warning" ? "status" : "note"}>
    <Icon size="sm" color={`var(--icon-feedback-${type})`} role="img" aria-label={t(FEEDBACK_LABELS[type])} />
    <Text variant="body-sm/normal">{children}</Text>
    {action && <Button size="small" variant="secondary" onClick={action.onClick}>{action.text}</Button>}
  </div>;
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
