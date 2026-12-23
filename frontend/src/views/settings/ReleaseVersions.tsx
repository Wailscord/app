import { Text } from "@/components/common";
import { isAndroid } from "@/platform/phone";
import type { UpdateStatus } from "@/platform/types";
import "./updates.css";

interface VersionRow {
  label: string;
  pinned: string | number;
  latest?: string | number;
  local?: string | number;
  changed: boolean;
  ahead?: boolean;
}

function Row({ label, pinned, latest, local, changed, ahead }: VersionRow) {
  return <tr>
    <th scope="row"><Text variant="body-sm/medium" color="text-subtle">{label}</Text></th>
    <td><Text variant="body-sm/normal">{pinned}</Text></td>
    <td><Text variant="body-sm/semibold" color={changed ? "text-feedback-warning" : "text-default"}>{latest || "Unknown"}</Text></td>
    <td><Text variant="body-sm/semibold" color={ahead ? "text-feedback-warning" : "text-default"}>{local || "Unknown"}</Text></td>
  </tr>;
}

function ModuleRow({ name, status }: { name: string; status: UpdateStatus }) {
  const { installed, pinned, latestHost, latestModules } = status;
  const supported = pinned.modules?.[name];
  const published = latestModules?.[name];
  const local = installed?.hostVersion === pinned.hostVersion ? installed.modules?.[name] : undefined;
  const sameHost = latestHost === pinned.hostVersion && latestModules != null;
  const repacked = sameHost && supported && published && supported.version === published.version && supported.sha256 !== published.sha256;
  const requirement = sameHost && supported && published && supported.required !== published.required;
  function describe(pkg: typeof supported) {
    if (!pkg) return "Not listed";
    const kind = requirement ? (pkg.required ? " required" : " optional") : "";
    return `v${pkg.version}${kind}${repacked ? ` (${pkg.sha256.slice(0, 8)})` : ""}`;
  }
  return <Row label={name} pinned={describe(supported)} latest={sameHost ? describe(published) : undefined}
    changed={sameHost && (supported?.version !== published?.version || !!repacked || !!requirement)}
    local={local ? `v${local}` : undefined} ahead={local != null && local > (supported?.version ?? 0)} />;
}

export function ReleaseVersions({ status }: { status: UpdateStatus }) {
  const { installed, pinned } = status;
  if (isAndroid) return null;
  const changedBuild = status.latestWebBuild !== 0 && status.latestWebBuild !== pinned.webBuildNumber;
  return <table className="releaseVersions" aria-label="Client versions">
    <thead><tr>
      <td />
      {["Supported", "Public", "Installed"].map((source) => <th key={source} scope="col">
        <Text variant="body-xs/semibold" color="text-muted">{source}</Text>
      </th>)}
    </tr></thead>
    <tbody>
      <Row label="Desktop host" pinned={pinned.hostVersion} latest={status.latestHost} changed={status.hostOutdated}
        local={installed?.hostVersion} ahead={status.localHostAhead} />
      {status.hostRepacked && pinned.hostSHA256 && (
        <Row label="Host SHA-256" pinned={pinned.hostSHA256.slice(0, 8)} latest={status.latestHostSHA256?.slice(0, 8)} changed />
      )}
      {status.archiveChanges?.map((name) => (
        <Row key={name} label={`${name} SHA-256`} pinned={pinned.archives?.[name]?.slice(0, 8) ?? "Unknown"}
          latest="Not listed" changed={false} local={installed?.archives?.[name]?.slice(0, 8)} ahead />
      ))}
      {status.runtimeChanges?.electron && (
        <Row label="Electron" pinned={pinned.runtime?.electron ?? "Unknown"} latest="Not listed"
          changed={false} local={status.runtimeChanges.electron} ahead />
      )}
      {status.runtimeChanges?.chromium && (
        <Row label="Chromium" pinned={pinned.runtime?.chromium ?? "Unknown"} latest="Not listed"
          changed={false} local={status.runtimeChanges.chromium} ahead />
      )}
      {pinned.nativeBuildNumber != null && (
        <Row label="Native build" pinned={pinned.nativeBuildNumber} latest={status.latestNativeBuild} changed={status.nativeOutdated} />
      )}
      <Row label="Web build" pinned={pinned.webBuildNumber} latest={status.latestWebBuild}
        changed={changedBuild} local={installed?.webBuildNumber} ahead={status.localWebAhead} />
      {(status.localWebRepacked || (status.webOutdated && !changedBuild)) && (
        <Row label="Web hash" pinned={pinned.webVersionHash.slice(0, 8)} latest={status.latestWebVersionHash.slice(0, 8)}
          local={installed?.webVersionHash.slice(0, 8)} changed={status.webOutdated} ahead={status.localWebRepacked} />
      )}
      {status.moduleChanges?.map((name) => <ModuleRow key={name} name={name} status={status} />)}
    </tbody>
  </table>;
}
