import { Text } from "@/components/common";
import { WarningIcon } from "@/icons";
import type { ExtensionFlag } from "@/platform/types";
import type { FlaggedExtension } from "./extensionForm";

const label = (flag: ExtensionFlag) => flag.level === "malicious" ? "Malicious" : "Potentially malicious";

export function FlagBadge({ flag }: { flag: ExtensionFlag }) {
  return <span className={`extensionFlag ${flag.level}`}>
    <WarningIcon size="xxs" color="currentColor" />
    <Text tag="span" variant="body-xs/semibold" color="currentColor">{label(flag)}</Text>
  </span>;
}

export function FlagReason({ flag }: { flag?: ExtensionFlag }) {
  if (!flag) return null;
  return <Text variant="body-sm/normal" color={flag.level === "malicious" ? "text-feedback-critical" : "text-feedback-warning"}>{flag.reason}</Text>;
}

export function FlagWarnings({ flagged }: { flagged: FlaggedExtension[] }) {
  return flagged.map(({ id, name, flag }) => <div key={id} className={`extensionWarning ${flag.level}`} role="alert">
    <WarningIcon size="sm" color="currentColor" />
    <div>
      <Text variant="body-md/semibold" color="currentColor">{name} is {label(flag).toLowerCase()}</Text>
      <Text variant="body-sm/normal">{flag.reason} {flag.level === "malicious" ? "Don't use it." : "Only use it if you know and trust its author."}</Text>
    </div>
  </div>);
}

export function riskyAction(flagged: FlaggedExtension[], action: string) {
  return flagged.length ? { confirmText: `${action} Anyway`, variant: "danger" as const } : { confirmText: action };
}
