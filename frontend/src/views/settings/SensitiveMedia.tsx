import { useCallback, useState, type ReactNode } from "react";
import { Select, TabBar, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { DenyIcon, EyeIcon, ImageIcon } from "@/icons";
import { familyIsManaged, useFamilyCenter } from "@/stores/familyCenter";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { AgeVerification, type FamilyVerificationHost } from "@/views/familyCenter/AgeVerification";
import { settingError } from "./prefs";
import { SettingRow } from "./ui";
import {
  sensitiveMediaDisabled, sensitiveMediaNeedsVerification, sensitiveMediaOptions, sensitiveMediaPatch,
  sensitiveMediaScopes, sensitiveMediaValues, type SensitiveMediaKind, type SensitiveMediaPolicy, type SensitiveMediaScope, type SensitiveMediaValues,
} from "./sensitiveMediaPolicy";
import "./privacy.css";

function currentMediaPolicy(): SensitiveMediaPolicy {
  const me = getCurrentUser(), region = useDataRestrictions.getState();
  return { nsfwAllowed: me?.nsfw_allowed, ageVerificationStatus: me?.age_verification_status, teenDefaults: region.teenDefaults, ageGates: region.ageGates, managed: familyIsManaged() };
}

export class SensitiveMediaVerificationRequired extends Error {
  constructor() { super("Age verification is required to show sensitive media."); this.name = "SensitiveMediaVerificationRequired"; }
}

export function setSensitiveMedia(kind: SensitiveMediaKind, scope: SensitiveMediaScope, value: number): Promise<void> {
  return editUserSettings(() => {
    const policy = currentMediaPolicy();
    if (policy.managed) throw new Error(t("6Af/cw"));
    if (sensitiveMediaDisabled(policy, scope) || !sensitiveMediaOptions(policy, scope).includes(value)) throw new Error(t("Wu8BK2"));
    if (sensitiveMediaNeedsVerification(policy, value)) throw new SensitiveMediaVerificationRequired();
    const values = sensitiveMediaValues(kind, setting("textAndImages", kind === "explicit" ? "explicitContentSettings" : "goreContentSettings") as Record<string, unknown> | undefined, setting("textAndImages", "explicitContentFilter"), policy);
    return sensitiveMediaPatch(kind, values, scope, value);
  });
}

const scopeTitles = { friends: "+uI23H", others: "Yh+HX1", servers: "FP+a42" } as const;
const redactionLabels = { 1: "5k5OFp", 2: "S49Uad", 3: "D/157Y" } as const;
function redactionLabel(value: number) {
  const Icon = value === 1 ? EyeIcon : value === 2 ? ImageIcon : DenyIcon;
  return <span className="sensitiveMediaOption"><Icon size="xs" color="currentColor" />{t(redactionLabels[value as 1 | 2 | 3])}</span>;
}

export function SensitiveMediaControls({ kind, verificationHost }: { kind: SensitiveMediaKind; verificationHost?: FamilyVerificationHost }) {
  const me = useCurrentUser();
  const managed = useFamilyCenter(familyIsManaged);
  const teenDefaults = useDataRestrictions((state) => state.teenDefaults), ageGates = useDataRestrictions((state) => state.ageGates);
  const raw = useUserSetting(() => setting("textAndImages", kind === "explicit" ? "explicitContentSettings" : "goreContentSettings")) as Record<string, unknown> | undefined;
  const legacy = useUserSetting(() => setting("textAndImages", "explicitContentFilter"));
  const policy = { nsfwAllowed: me?.nsfw_allowed, ageVerificationStatus: me?.age_verification_status, managed, teenDefaults, ageGates };
  const values = sensitiveMediaValues(kind, raw, legacy, policy);
  const [pending, setPending] = useState(false), [verify, setVerify] = useState(false);
  const closeVerification = useCallback(() => setVerify(false), []);
  const save = async (scope: SensitiveMediaScope, value: number) => {
    setPending(true);
    try { await setSensitiveMedia(kind, scope, value); }
    catch (error) {
      if (error instanceof SensitiveMediaVerificationRequired) setVerify(true);
      else settingError(error);
    } finally { setPending(false); }
  };
  return <>
    <SensitiveMediaRows kind={kind} policy={policy} values={values} pending={pending} onChange={save} />
    {verify && !managed && <AgeVerification onClose={closeVerification} host={verificationHost} />}
  </>;
}

interface MediaRowsProps {
  kind: SensitiveMediaKind;
  policy: SensitiveMediaPolicy;
  values: SensitiveMediaValues;
  pending: boolean;
  dmOnly?: boolean;
  onChange: (scope: SensitiveMediaScope, value: number) => void;
}

export function SensitiveMediaRows({ kind, policy, values, pending, dmOnly, onChange }: MediaRowsProps) {
  return <div className="sensitiveMediaPanel">
    {sensitiveMediaScopes.map((scope) => {
      if (dmOnly && scope === "servers") return null;
      const disabled = pending || sensitiveMediaDisabled(policy, scope);
      const row = <div className="sensitiveMediaRow" aria-disabled={disabled || undefined}>
        <Text variant="body-md/medium" color={disabled ? "text-muted" : "text-strong"}>{t(scopeTitles[scope])}</Text>
        <Select className="sensitiveMediaSelect" aria-label={t(scopeTitles[scope])} value={String(values[scope])} fullWidth={false} disabled={disabled}
          options={sensitiveMediaOptions(policy, scope).map((value) => ({ value: String(value), label: redactionLabel(value) }))} onChange={(value) => onChange(scope, Number(value))} />
      </div>;
      return <SettingRow key={scope} title={t(scopeTitles[scope])}>{policy.managed ? <Tooltip text={t("6Af/cw")} labelChild={false}><div>{row}</div></Tooltip> : row}</SettingRow>;
    })}
    <Text variant="body-sm/normal" color="text-muted">{t(kind === "explicit" ? "Wnojv1" : "XgH9eh")}</Text>
  </div>;
}

export function SensitiveMediaFilters({ children }: { children?: (kind: SensitiveMediaKind) => ReactNode }) {
  const [kind, setKind] = useState<SensitiveMediaKind>("explicit");
  return <div className="sensitiveMediaFilters">
    <TabBar type="side" selected={kind} aria-label={t("Hj/But")} items={[{ id: "explicit", label: t("GYpoAq") }, { id: "gore", label: t("16/3Bi") }]} onSelect={(value) => setKind(value as SensitiveMediaKind)} />
    <div role="tabpanel" key={kind} aria-label={t(kind === "explicit" ? "GYpoAq" : "16/3Bi")}>
      {children ? children(kind) : <SensitiveMediaControls kind={kind} />}
    </div>
  </div>;
}
