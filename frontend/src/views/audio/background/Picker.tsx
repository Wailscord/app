import { lazy, Suspense, useState, type MouseEvent, type ReactNode } from "react";
import { Button, ContextMenu, Modal, NewBadge, openContextMenu, Spinner, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { BlurBackgroundIcon, DenyIcon, ImagePlusIcon, NitroWheelIcon, PlayIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { readJSON, writeJSON } from "@/stores/core";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSettings } from "@/views/settings/store";
import { useBackgroundAssets } from "./assets";
import { presets } from "@/discord/videoBackground";
import { mediaFor, maxAssets, sameChoice, type Background } from "./choices";
import { currentBackground } from "./preference";
import "./picker.css";

const Upload = lazy(() => import("./BackgroundUpload").then(m => ({ default: m.BackgroundUpload })));

function BackgroundOffer({ close, dismiss }: { close(): void; dismiss?(): void }) {
  return <Modal title={t("fHqiDW")} subtitle={t("3AhdkK")} onClose={close} footer={<>
    <Button variant="secondary" onClick={() => { close(); dismiss?.(); openSettings("nitro"); }}>{t("ZnqyZ2")}</Button>
    <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { close(); dismiss?.(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
  </>}>
    <img alt="" className="videoBackgroundOffer" src={proxied("https://cdn.discordapp.com/assets/content/23197646a32c50a0567843254b454f9364f63488e409760a48fcef695e177401.svg")} />
  </Modal>;
}

function Thumbnail({ value }: { value: Exclude<Background, "blur" | null> }) {
  const [hover, setHover] = useState(false);
  const reduced = useReducedMotion();
  const { src, video, gif } = mediaFor(value, 720, hover && !reduced);
  const motion = video || gif || typeof value === "object" && value.asset.startsWith("a_");
  return <span className="videoBackgroundMedia" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
    {video ? <video src={src} muted loop playsInline preload="metadata" onMouseEnter={e => {
      if (!reduced) void e.currentTarget.play().catch(() => { });
    }} onMouseLeave={e => e.currentTarget.pause()} /> : <img alt="" src={src} />}
    {motion && <span className="videoBackgroundPlay"><PlayIcon size="xxs" color="currentColor" /></span>}
  </span>;
}

const customSeen = "customBackgroundTipSeen";
interface TileProps {
  badge?: boolean;
  onLeave?(): void;
  label: string;
  hint?: string;
  selected?: boolean;
  disabled?: boolean;
  variant?: string;
  click(): void;
  menu?(event: MouseEvent): void;
  children: ReactNode;
}

function Tile({ label, hint, selected, disabled, variant, click, menu, badge, onLeave, children }: TileProps) {
  const button = <button type="button" className="videoBackgroundChoice wc-focus-ring" data-variant={variant} aria-label={label} onMouseLeave={onLeave} onBlur={onLeave}
    aria-pressed={selected} aria-disabled={disabled} onClick={disabled ? undefined : click} onContextMenu={menu}>
    <span className="videoBackgroundInner">{children}</span>
    {badge && <span className="videoBackgroundNew"><NewBadge /></span>}
  </button>;
  return hint ? <Tooltip text={hint}>{button}</Tooltip> : button;
}

export function BackgroundPicker({ value, select, dismiss }: {
  value: Background; select(value: Background): void; dismiss?(): void;
}) {
  const [modal, setModal] = useState<"offer" | "upload">();
  const [fresh, setFresh] = useState(() => !readJSON(customSeen, false));
  const seen = () => { if (fresh) { writeJSON(customSeen, true); setFresh(false); } };
  const { assets, mutate, granted, busy, error, reload } = useBackgroundAssets(value, select);
  const limit = assets.length >= maxAssets;
  const close = () => setModal(undefined);
  if (modal === "upload" && (!granted || busy) || modal === "offer" && granted) close();
  function option(item: Exclude<Background, "blur" | null>, label: string) {
    const custom = typeof item === "object";
    const selected = sameChoice(value, item);
    function menu(event: MouseEvent) {
      const active = selected || sameChoice(currentBackground(), item);
      openContextMenu(event, done => <ContextMenu aria-label={t("ptxALO")} onClose={done} items={[{
        type: "item", id: "remove", label: t(!custom ? "hFYUDN" : active ? "xh/P/8" : "oKuPwe"),
        disabled: !custom || active || busy, color: "danger", action: () => { if (custom) void mutate(item); },
      }]} />);
    }
    return <Tile key={custom ? item.id : item} label={label} hint={label} selected={selected} click={() => select(item)} menu={menu}>
      <Thumbnail value={item} />
    </Tile>;
  }
  return <fieldset className="videoBackgrounds">
    <Text tag="legend" variant="body-md/semibold" color="text-strong">{t("lZTUPs")}</Text>
    {error && <div role="alert"><Text color="text-feedback-critical">{error}</Text>
      <Button variant="secondary" size="small" onClick={reload}>{t("w3ND8L")}</Button></div>}
    <div className="videoBackgroundChoices">
      <Tile label={t("fUdMeO")} selected={value === null} click={() => select(null)}>
        <DenyIcon size="custom" width={18} height={18} /><Text variant="body-sm/normal" color="currentColor">{t("fUdMeO")}</Text>
      </Tile>
      <Tile label={t("LhSyL8")} selected={value === "blur"} click={() => select("blur")}>
        <img alt="" className="videoBackgroundBlur" src={proxied("https://cdn.discordapp.com/assets/content/9b1bb92a5685e3f1d67378826197687bb24f8cf1319a4ab2375fbc8a3fb7d0fe.png")} />
        <BlurBackgroundIcon size="custom" width={18} height={18} /><Text variant="body-sm/normal" color="currentColor">{t("LhSyL8")}</Text>
      </Tile>
      <Tile label={t("1t7U8W")} variant="custom" disabled={granted && (limit || busy)} click={() => setModal(granted ? "upload" : "offer")}
        badge={fresh} onLeave={seen} hint={fresh ? t("5TUJOv") : limit ? t("ykGFeD", { maxCustomBackgrounds: maxAssets }) : t(granted ? "Qx0tFc" : "IqE0T/")}>
        {busy && granted ? <Spinner aria-label={t("pfChQr")} /> : <ImagePlusIcon size="custom" width={18} height={18} />}
        <Text variant="body-sm/normal" color="currentColor"><NitroWheelIcon size="xs" />{t("1t7U8W")}</Text>
      </Tile>
      {granted && assets.map(item => option(item, t("T+yRY3")))}
      {presets.map(({ id, name }) => option(id, t(name)))}
    </div>
    {modal === "offer" && !granted && <BackgroundOffer close={close} dismiss={dismiss} />}
    {modal === "upload" && granted && !busy && <Suspense fallback={<Spinner aria-label={t("pfChQr")} />}>
      <Upload close={close} apply={data => { close(); void mutate(data); }} />
    </Suspense>}
  </fieldset>;
}
