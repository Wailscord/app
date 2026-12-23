import { useMemo } from "react";
import { Checkbox, CopyButton, Heading, RadioGroup, Select, Text, TextArea, TextInput } from "@/components/common";
import { CircleErrorIcon, CircleInformationIcon, EyeSlashIcon, LinkExternalSmallIcon, MicrophoneWarningIcon, VoiceNormalIcon } from "@/icons";
import { t, useLocale } from "@/i18n";
import { Markdown, parserFor, RULES } from "@/markdown";
import { contentLink } from "@/markdown/links";
import { checkboxChoices, noticeVisible, reportOptions, validReportText } from "./reportFieldValues";
import type { ReportElement, ReportFieldData, ReportValue, ReportValues } from "./reportMenu";
import "./reportFields.css";

interface ReportFieldsProps {
  elements: ReportElement[];
  values: ReportValues;
  onChange(name: string, value: ReportValue): void;
  disabled: boolean;
}

const { escape, strong, em, u, s, inlineCode, br, link, autolink, url, text } = RULES;
const parseCopy = parserFor({ escape, strong, em, u, s, inlineCode, br, link, autolink, url,
  text: { ...text, parse: ([content]) => ({ type: "text", content }) },
});

export function ReportCopy({ body }: { body?: string }) {
  return typeof body === "string" && body !== "" ? <Markdown nodes={parseCopy(body, { inline: true, allowLinks: true })} /> : null;
}

function Selection({ type, data, value, onChange, required, disabled }: {
  type: string;
  data: ReportFieldData;
  value: string;
  onChange(value: string): void;
  required?: boolean;
  disabled: boolean;
}) {
  const locale = useLocale();
  const options = useMemo(() => {
    const source = reportOptions(data);
    if (type !== "country_select") return source.map(({ label, value }) => ({ label, value }));
    const names = new Intl.DisplayNames(locale, { type: "region", fallback: "none" });
    return source.map(({ label, value }) => ({
      value,
      label: /^[A-Z]{2}$/.test(value) ? names.of(value) ?? label : label,
    })).sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [type, data, locale]);
  const props = { options, value: value || null, onChange, disabled, "aria-label": data.title };
  return <div className="reportFieldGroup">
    {data.title && <Text variant="body-md/medium" color="text-strong">{data.title}{required && <span className="fieldRequired" aria-hidden>*</span>}</Text>}
    {type === "radio_group" ? <RadioGroup {...props} /> : <Select {...props} placeholder={data.placeholder ?? t("mQS8Is")} />}
  </div>;
}

function InformationRows({ data }: { data: ReportFieldData }) {
  if (!Array.isArray(data.rows)) return null;
  return <div className="reportFieldCard">
    {data.header && <Heading variant="heading-xs/medium">{data.header}</Heading>}
    <ul className="reportFieldGroup">
      {data.rows.map((row, index) => {
        if (typeof row?.title !== "string") return null;
        const Icon = row.icon === "eye_slash" ? EyeSlashIcon : row.icon === "microphone_warning" ? MicrophoneWarningIcon : row.icon === "voice" ? VoiceNormalIcon : null;
        return <li key={index} className="reportFieldRow">
          {Icon && <Icon size="sm" color="currentColor" />}
          <div>
            <Text variant="body-sm/medium" color="text-strong">{row.title}</Text>
            {typeof row.description === "string" && <Text variant="body-xs/medium" color="text-muted">{row.description}</Text>}
          </div>
        </li>;
      })}
    </ul>
    {data.footer && <Text variant="body-xs/normal" color="text-muted"><ReportCopy body={data.footer} /></Text>}
  </div>;
}

export function ReportFields({ elements, values, onChange, disabled }: ReportFieldsProps) {
  return elements.map(({ type, name, data, should_submit_data: required }, index) => {
    if (data == null || typeof data !== "object") return null;
    const current = name && Object.hasOwn(values, name) ? values[name] : undefined;
    if (Array.isArray(data)) {
      if (type !== "checkbox" || !name || !checkboxChoices(data)) return null;
      const checked = Array.isArray(current) ? current : [];
      return <div className="reportFieldGroup" role="group" key={index}>
        {data.map(([id, label, description]) => <Checkbox key={id} disabled={disabled} checked={checked.includes(id)} description={description}
          onChange={(selected) => onChange(name, selected ? [...checked, id] : checked.filter((item) => item !== id))}>{label}</Checkbox>)}
      </div>;
    }
    if (data.title != null && typeof data.title !== "string") return null;
    const value = typeof current === "string" ? current : "";
    switch (type) {
      case "radio_group":
      case "dropdown":
      case "country_select":
        return name ? <Selection key={index} type={type} data={data} value={value} onChange={(choice) => onChange(name, choice)} required={required} disabled={disabled} /> : null;
      case "free_text": {
        if (!name) return null;
        const props = {
          value, required, disabled, label: data.title, description: typeof data.description === "string" ? data.description : undefined, placeholder: data.placeholder,
          maxLength: data.character_limit, onChange: (input: string) => onChange(name, input),
          error: value && !validReportText(data, value) ? t("24xrGb") : undefined,
        };
        return <div key={index} className="reportFieldGroup">
          {data.rows === 1 ? <TextInput {...props} /> : <TextArea {...props} rows={typeof data.rows === "number" ? data.rows : undefined} />}
          {data.subtitle && <Text variant="body-xs/normal" color="text-muted"><ReportCopy body={data.subtitle} /></Text>}
        </div>;
      }
      case "inline_notice": {
        if (!noticeVisible(data.visible_when, elements, values)) return null;
        if (!data.body) return null;
        const Icon = data.notice_type === "critical" || data.notice_type === "warning" ? CircleErrorIcon : CircleInformationIcon;
        return <div key={index} className="reportFieldNotice reportFieldRow" data-notice={data.notice_type} role={data.visible_when ? "status" : "none"}>
          <Icon size="sm" color="currentColor" /><Text variant="body-sm/normal"><ReportCopy body={data.body} /></Text>
        </div>;
      }
    }
    if (data.is_localized !== true || (data.header != null && typeof data.header !== "string")) return null;
    switch (type) {
      case "text":
        return data.header || data.body ? <div key={index} className="reportFieldGroup">
          {data.header && <Heading variant="heading-sm/semibold">{data.header}</Heading>}
          {data.body && <Text variant="body-md/normal" color="text-subtle"><ReportCopy body={data.body} /></Text>}
        </div> : null;
      case "text_line_resource":
        return <div key={index} className="reportFieldCard">
          {data.title && <Heading variant="heading-xs/semibold">{data.title}</Heading>}
          <Text variant="body-sm/normal"><ReportCopy body={data.body} /></Text>
          {typeof data.sms === "string" && data.sms !== "" && <div className="reportFieldRow reportFieldSms">
            <Text variant="body-md/normal" selectable>{data.sms}</Text>
            <CopyButton text={data.sms} label={t("OpuAlK")} variant="secondary" />
          </div>}
        </div>;
      case "external_link": {
        if (typeof data.link_text !== "string" || !data.link_text || typeof data.url !== "string") return null;
        const props = contentLink(data.url);
        if (!props.href) return null;
        return <a key={index} className="reportFieldRow reportFieldLink" {...props}>
          <div>
            <Text variant="body-md/normal">{data.link_text}</Text>
            {typeof data.link_description === "string" && data.link_description !== "" && <Text variant="body-md/normal" color="text-muted">{data.link_description}</Text>}
          </div>
          <LinkExternalSmallIcon size="sm" color="currentColor" />
        </a>;
      }
      case "info_rows":
        return <InformationRows key={index} data={data} />;
      default:
        return null;
    }
  });
}
