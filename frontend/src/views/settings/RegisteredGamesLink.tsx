import { useEffect, useState } from "react";
import { tx, t } from "@/i18n";
import { GameControllerIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { refreshed } from "@/stores/copyRefresh";
import { useCurrentUser } from "@/stores/user";
import { useSettingsNavigation } from "./navigation";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { NavigatorSetting, RelatedSettings } from "./ui";

function useRegisteredNames(account: string | undefined) {
  const [state, setState] = useState<{ account: string; names: string[] }>();
  useEffect(() => {
    if (!account) return;
    let active = true;
    AppService.registeredGames(account).then(({ games }) => { if (active) setState({ account, names: games.map((game) => game.name) }); },
      (error: unknown) => { if (active) console.error("[settings] registered games unavailable", error); });
    return () => { active = false; };
  }, [account]);
  return state && state.account === account ? state.names : [];
}

export function RegisteredGamesLink({ related }: { related?: boolean }) {
  const { navigate } = useSettingsNavigation();
  const hidden = useStreamerMode(hidePersonalInformation);
  const account = useCurrentUser()?.id;
  const names = useRegisteredNames(hidden || isAndroid ? undefined : account);
  if (!names.length) return null;
  const values = { count: names.length, nameCount: Math.min(names.length, 2), game1: names[0], game2: names[1] ?? "" };
  return <RelatedSettings>
    <NavigatorSetting icon={GameControllerIcon} title={t(refreshed("AVDyEj", "D5lymY"))} subtitle={related ? tx("6nRCFl", { ...values, also: "true" }) : tx("GaTAYM", values)}
      onClick={() => navigate("registered-games")} />
  </RelatedSettings>;
}
