export type ReportValue = string | string[];
export type ReportValues = Record<string, ReportValue>;
export type CheckboxChoice = [string, string, string?, boolean?];

export interface ReportFieldData {
  title?: string;
  subtitle?: string;
  description?: string;
  placeholder?: string;
  header?: string;
  body?: string;
  is_localized?: boolean;
  rows?: number | { icon?: string; title: string; description?: string }[];
  pattern?: string;
  notice_type?: string;
  sms?: string;
  footer?: string;
  character_limit?: number;
  options?: { label: string; value: string }[];
  url?: string;
  link_text?: string;
  link_description?: string;
  visible_when?: { element_name?: string; element_type?: string; value: string };
  type?: string;
  message?: string;
}

export interface ReportElement {
  type: string;
  name?: string;
  data?: ReportFieldData | CheckboxChoice[];
  should_submit_data?: boolean;
  require_all_options?: boolean;
}

export type ReportNodeId = number | string;

export interface ReportNode {
  id: ReportNodeId;
  key?: string;
  report_type?: string;
  header?: string;
  subheader?: string;
  info?: string;
  elements: ReportElement[];
  children?: [string, ReportNodeId][];
  is_auto_submit?: boolean;
  button?: { type: "submit" | "next" | "done" | "cancel"; target?: ReportNodeId | null };
}

export interface ReportMenu {
  version: string | number;
  variant: string;
  language?: string;
  root_node_id: ReportNodeId;
  success_node_id: ReportNodeId;
  fail_node_id?: ReportNodeId;
  nodes: Record<string, ReportNode>;
}
