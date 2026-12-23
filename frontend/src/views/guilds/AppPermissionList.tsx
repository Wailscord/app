import { Text } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, XSmallIcon } from "@/icons";
import { installPermissions } from "@/stores/actions/appInstall";
import { ALL, Permissions } from "@/utils/permissions";
import { installPermissionLabel, permissionLabel } from "./permissionLabels";
import "./appPermissionList.css";

interface Props {
  mask: bigint;
  kind: "directory" | "bot" | "command";
}

export function AppPermissionList({ mask, kind }: Props) {
  const granted = installPermissions(kind === "command" && !mask ? Permissions.ADMINISTRATOR : mask);
  const denied = kind === "bot" ? installPermissions(ALL & ~mask) : undefined;
  if (!granted.length && !denied?.length) return null;
  const label = kind === "directory" ? installPermissionLabel : permissionLabel;
  return <div className={`appPermissionList appPermissionList-${kind}`}>
    {granted.length > 0 && <>
      {kind !== "command" && <Text variant="heading-xs/semibold" color="text-strong">{t(kind === "bot" ? "hA4+su" : "SLgiNH")}</Text>}
      <ul>{granted.map((name) => <li key={name}><CheckmarkLargeIcon size="xs" color="var(--status-positive)" />
        <Text tag="span" variant="body-sm/normal">{label(name)}</Text></li>)}</ul>
    </>}
    {!!denied?.length && <>
      <Text variant="heading-xs/semibold" color="text-strong">{t("/rEZ2i")}</Text>
      <ul>{denied.map((name) => <li key={name}><XSmallIcon size="xs" color="var(--icon-feedback-critical)" />
        <Text tag="span" variant="body-sm/normal">{label(name)}</Text></li>)}</ul>
    </>}
  </div>;
}
