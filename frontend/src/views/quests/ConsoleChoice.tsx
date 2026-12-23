import { useSyncExternalStore } from "react";
import { Modal, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { openModal } from "@/views/menus/shared";
import { providers } from "@/views/settings/connectionProviders";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import "@/views/settings/connectedApps.css";
import { connectConsole, type ConsoleProvider } from "./console";

function ConsoleChoice({ supported, close }: { supported: ConsoleProvider[]; close: () => void }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  return <Modal title={t("syl6HS")} size="small" onClose={close}>
    <div className="connectionLaunchers">
      {supported.map((provider) => <Tooltip key={provider} text={providers[provider][0]} labelChild={false}>
        <button type="button" aria-label={providers[provider][0]} onClick={() => { close(); void connectConsole(provider); }}><ProviderMark provider={provider} light={light} /></button>
      </Tooltip>)}
    </div>
  </Modal>;
}

export function chooseConsole(supported: ConsoleProvider[]) {
  if (supported.length === 1) void connectConsole(supported[0]);
  else openModal((close) => <ConsoleChoice supported={supported} close={close} />);
}
