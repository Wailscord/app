import { icon, type IconProps } from "@/icons/icon";
import { CompassIcon, GameControllerIcon, HubIcon, LinkIcon, RobotIcon, WebhookIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import type { ComponentType } from "react";

export const JoinSource = { Bot: 1, Integration: 2, Discovery: 3, Hub: 4, Invite: 5, Vanity: 6, Manual: 7, LinkedChannel: 8 } as const;

const EditIcon = icon(({ color, colorClass }) => <>
  <path fill={color} className={colorClass} d="M20.414 2.58599C21.195 3.36699 21.195 4.63299 20.414 5.41399L14.051 11.779L11.222 8.94999L17.586 2.58599C18.367 1.80499 19.633 1.80499 20.414 2.58599Z" />
  <path fill={color} className={colorClass} d="M13.622 15.035L6.552 16.449L7.966 9.378L13.344 4H4C2.897 4 2 4.898 2 6V20C2 21.103 2.897 22 4 22H18C19.103 22 20 21.103 20 20V8.656L13.622 15.035Z" />
  <path fill={color} className={colorClass} d="M9.80801 10.365L12.636 13.192L9.10101 13.899L9.80801 10.365Z" />
</>);

const icons: Partial<Record<number, ComponentType<IconProps>>> = {
  [JoinSource.Bot]: RobotIcon, [JoinSource.Integration]: WebhookIcon, [JoinSource.Discovery]: CompassIcon, [JoinSource.Hub]: HubIcon,
  [JoinSource.Invite]: LinkIcon, [JoinSource.Vanity]: LinkIcon, [JoinSource.Manual]: EditIcon, [JoinSource.LinkedChannel]: GameControllerIcon,
};
export const joinIcon = (source: number) => icons[source];

const methods: Record<number, MessageKey> = {
  1: "HumZAi", 2: "gmCUFw", 3: "Ql/e9Y", 4: "Op8B3O", 5: "/3vIRd", 6: "dGiD1O", 7: "vdu7oS", 8: "9/ZreX",
};
const integrations: Partial<Record<string, MessageKey>> = { twitch: "AVGAkw", youtube: "PHSAsn" };
export function methodName(source?: number | null, integration?: string | null) {
  return t((source === JoinSource.Integration && integration ? integrations[integration] : undefined) ?? methods[source ?? 0] ?? "DvMBkS");
}

export function joinLabel(source: number, code?: string | null, integration?: string | null) {
  if (code && (source === JoinSource.Invite || source === JoinSource.Vanity)) return code;
  if (code && source === JoinSource.Manual) return t("VHLp+u", { code });
  return methodName(source, integration);
}
