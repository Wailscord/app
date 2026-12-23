import { Window } from "@wailsio/runtime";
import { t, useLocale } from "@/i18n";
import "./windowButtons.css";

export function WindowButtons() {
  useLocale();
  return <div className="tbar_systemBar tbar_show tbar_fixed"><div className="tbar_winButtons">
    <button className="tbar_winButton tbar_winButtonMinMax" aria-label={t("CxOC4U")} tabIndex={-1} onClick={() => void Window.Minimise()}>
      <svg aria-hidden width={12} height={12} viewBox="0 0 12 12"><rect fill="currentColor" width={10} height={1} x={1} y={6} /></svg>
    </button>
    <button className="tbar_winButton tbar_winButtonMinMax" aria-label={t("G1u0hK")} tabIndex={-1} onClick={() => void Window.ToggleMaximise()}>
      <svg aria-hidden width={12} height={12} viewBox="0 0 12 12"><rect width={9} height={9} x={1.5} y={1.5} fill="none" stroke="currentColor" /></svg>
    </button>
    <button className="tbar_winButton tbar_winButtonClose" aria-label={t("ZdNUj2")} tabIndex={-1} onClick={() => void Window.Close()}>
      <svg aria-hidden width={12} height={12} viewBox="0 0 12 12"><polygon fill="currentColor" points="11 1.576 6.583 6 11 10.424 10.424 11 6 6.583 1.576 11 1 10.424 5.417 6 1 1.576 1.576 1 6 5.417 10.424 1" /></svg>
    </button>
  </div></div>;
}
