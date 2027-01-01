import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal, Slider, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t } from "@/i18n";
import { OrbsIcon, VoiceLowIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { acceptVoid, flushVoid, openVoidStore, setVoidTiers, setVoidVolume, spendOrb, toggleVoidMute, useOrbVoid, voidBalance, voidRank, voidTotal, type VoidTier } from "@/stores/orbVoid";
import { openModal } from "@/views/menus/shared";
import { badgeArt, badgeId, fetchBadges } from "../badges/directory";
import { calm, Director, lively } from "./director";
import { voidQuality, type Quality } from "./renderer";
import { RollingNumber } from "./RollingNumber";
import { useElevatorMusic, VoidSound } from "./sound";
import { OutOfOrbs, VoidTerms } from "./VoidDialogs";
import { VoidStage } from "./VoidStage";
import { VoidSurroundings } from "./VoidSurroundings";
import "./void.css";

const orbArt = "https://cdn.discordapp.com/assets/content/a1c1ab55aa0de5eda78ca8107f50197f94c1a80fc8acb5990f459a4c0ddf4fe8.png";

function useTiers() {
  const [tiers, setTiers] = useState<readonly VoidTier[]>([]);
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const badge = (await fetchBadges(privatePanelSession(() => mounted))).find(({ badge_id }) => badge_id === badgeId.void);
      if (!mounted) return;
      const next = (badge?.tiers ?? []).flatMap(({ name, requirements, simple_icon_url, complex_icon_static_url }) => {
        const threshold = requirements?.[0]?.threshold;
        return threshold == null ? [] : [{ name: name ?? "", threshold, icon: badgeArt(simple_icon_url), art: badgeArt(complex_icon_static_url, simple_icon_url) }];
      }).toSorted((a, b) => a.threshold - b.threshold);
      setVoidTiers(next);
      setTiers(next);
    })().catch(() => undefined);
    return () => { mounted = false; };
  }, []);
  return tiers;
}

function useDirector() {
  const reduced = useReducedMotion();
  const [quality, setQuality] = useState<Quality>(voidQuality);
  const [director] = useState(() => new Director());
  director.tuning = reduced || quality !== "full" ? calm : lively;
  useEffect(() => {
    const update = () => director.clock.pause(document.hidden || !document.hasFocus());
    const hide = () => { if (document.hidden) flushVoid(); update(); };
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    window.addEventListener("pagehide", flushVoid);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      window.removeEventListener("pagehide", flushVoid);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [director]);
  return { director, quality, setQuality, echoes: !reduced && quality === "full" };
}

function useVoidSound(director: Director, rank: number) {
  const sound = useRef<VoidSound>(undefined);
  useEffect(() => {
    const player = sound.current = new VoidSound(director);
    return () => { player.close(); sound.current = undefined; };
  }, [director]);
  useEffect(() => sound.current?.setRank(rank), [rank, director]);
  useElevatorMusic(director);
  return sound;
}

interface Milestone { tier: VoidTier; key: number }

function MilestoneToast({ tier, done }: { tier: VoidTier; done(): void }) {
  const [leaving, setLeaving] = useState(false);
  const finish = useEffectEvent(done);
  useEffect(() => {
    const leave = setTimeout(setLeaving, 3000, true), end = setTimeout(finish, 3520);
    return () => { clearTimeout(leave); clearTimeout(end); };
  }, []);
  const art = proxied(tier.art ?? tier.icon);
  return <div className="voidToast" data-leaving={leaving || undefined} role="status">
    {art && <img src={art} alt="" />}
    <div><Text tag="span" variant="heading-xs/semibold" color="text-default">{tier.name}</Text>
      <Text variant="body-xs/medium" color="text-subtle">{t("e0rggb", { count: tier.threshold })}</Text></div>
  </div>;
}

function Volume() {
  const volume = useOrbVoid((state) => state.volume), muted = useOrbVoid((state) => state.muted);
  const shown = muted ? 0 : volume, Icon = !shown ? VoiceXIcon : shown < 100 ? VoiceLowIcon : VoiceNormalIcon;
  return <div className="voidVolume">
    <button type="button" className="wc-focus-ring" aria-label={t("19lt24")} onClick={toggleVoidMute}><Icon size="xs" color="currentColor" /></button>
    <div><Slider mini value={shown} min={0} max={200} aria-label={t("19lt24")} onChange={setVoidVolume} /></div>
  </div>;
}

function Progress({ tiers, rank, total, milestone }: { tiers: readonly VoidTier[]; rank: number; total: number; milestone?: number }) {
  const next = tiers.at(rank + 1), maxed = tiers.length > 0 && rank === tiers.length - 1;
  const floor = rank >= 0 ? tiers[rank].threshold : 0, top = maxed ? Math.max(total, 1) : next?.threshold ?? Math.max(total, 1);
  const percent = maxed ? 100 : next ? Math.min(100, Math.max(0, 100 * (total - floor) / (top - floor))) : 0;
  const icon = proxied(next?.icon);
  return <div className="voidProgress">
    <div>{maxed ? <Text tag="span" variant="heading-xs/medium" color="text-default">{t("rfBNN3")}</Text> : <>
      <span><Text tag="span" variant="heading-xs/medium" color="text-muted">{t("0VlVju")}</Text>
        {next && <Text tag="span" variant="heading-xs/semibold" color="text-default" tabularNumbers>{next.threshold.toLocaleString(getLocale())}</Text>}</span>
      {next && <span><Text tag="span" variant="heading-xs/medium" color="text-default">{next.name}</Text>{icon && <img src={icon} alt="" />}</span>}
    </>}</div>
    <div className="voidBar"><div role="progressbar" aria-label={t("+5QXTB")} aria-valuemin={floor} aria-valuemax={top} aria-valuenow={total}><div style={{ width: `${percent}%` }} /></div>
      {milestone != null && <span key={milestone} className="voidSurge" aria-hidden />}</div>
  </div>;
}

function useSpending(director: Director, tiers: readonly VoidTier[], sound: ReturnType<typeof useVoidSound>, leave: () => void) {
  const [milestone, setMilestone] = useState<Milestone>();
  const open = useRef(false);
  const best = useRef<number>(undefined);
  const ready = useOrbVoid((state) => state.maxBatch != null);
  useEffect(() => { if (ready && tiers.length && best.current == null) best.current = voidRank(tiers, voidTotal(useOrbVoid.getState()) ?? 0); }, [ready, tiers]);
  function ask(render: (close: () => void) => ReturnType<typeof VoidTerms>) {
    if (open.current) return;
    open.current = true;
    openModal((close) => render(() => { open.current = false; close(); }));
  }
  function toss() {
    const state = useOrbVoid.getState();
    if (!state.consented) {
      ask((close) => <VoidTerms close={close} accept={() => { acceptVoid(); director.swallow(Math.PI / 2, director.coreRadius(), director.clock.now()); }} />);
      return false;
    }
    const total = spendOrb();
    if (total == null) {
      if (state.maxBatch != null && state.eligible && (voidBalance(state) ?? 0) < 1) ask((close) => <OutOfOrbs close={close} leave={leave} />);
      return false;
    }
    sound.current?.toss();
    const rank = voidRank(tiers, total);
    if (best.current != null && rank > best.current) {
      best.current = rank;
      setMilestone({ tier: tiers[rank], key: total });
      sound.current?.tier();
    }
    return true;
  }
  return { toss, milestone, dismiss: () => setMilestone(undefined), ready };
}

function useRankColor(director: Director, rank: number, known: boolean) {
  const previous = useRef<number>(undefined);
  useEffect(() => {
    director.setRank(rank, known && previous.current != null && rank > previous.current, director.clock.now());
    previous.current = known ? rank : undefined;
  }, [director, rank, known]);
}

function VoidContent({ leave }: { leave(): void }) {
  const { director, quality, setQuality, echoes } = useDirector();
  const tiers = useTiers();
  const total = useOrbVoid(voidTotal) ?? 0, balance = useOrbVoid(voidBalance) ?? 0, eligible = useOrbVoid((state) => state.eligible);
  const rank = voidRank(tiers, total);
  const sound = useVoidSound(director, rank);
  const { toss, milestone, dismiss, ready } = useSpending(director, tiers, sound, leave);
  useRankColor(director, rank, ready && tiers.length > 0);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const [outer, setOuter] = useState<Element | null>(null);
  useLayoutEffect(() => setOuter(stage?.closest(".modalOuterContainer") ?? null), [stage]);
  const degrade = useCallback(() => setQuality("still"), [setQuality]);
  const closed = ready && !eligible ? t("qf3+h9") : undefined;
  return <>
    {outer && stage && createPortal(<VoidSurroundings director={director} echoes={echoes} stage={stage} />, outer)}
    <div className="voidArt">
      <div ref={setStage}><VoidStage director={director} quality={quality} rank={rank} label={closed ?? t("CrvXky")} toss={toss} degrade={degrade} /></div>
      <div className="voidHeader">
        <Text variant="display-md" color="text-strong">{t("hUfeUJ")}</Text>
        <div><Text tag="span" variant="heading-xs/medium" color="text-overlay-light">{t("9QAJ8n")}</Text>
          <Text tag="span" variant="heading-xs/semibold" color="text-overlay-light" tabularNumbers>{balance.toLocaleString(getLocale())}</Text>
          <OrbsIcon size="sm" color="var(--icon-overlay-light)" aria-hidden /></div>
      </div>
      {milestone && <MilestoneToast key={milestone.key} tier={milestone.tier} done={dismiss} />}
      {closed && <Text variant="body-sm/medium" color="text-strong" className="voidClosed">{closed}</Text>}
    </div>
    <Volume />
    <div className="voidFooter">
      <div className="voidTally"><Text variant="body-xs/medium" color="text-strong">{t("JxuATR")}</Text>
        <Text variant="display-md" color="text-strong"><RollingNumber value={total} /><img src={proxied(orbArt)} alt={t("ElYQFS")} /></Text></div>
      <Progress tiers={tiers} rank={rank} total={total} milestone={milestone?.key} />
    </div>
  </>;
}

export function VoidModal({ close }: { close(): void }) {
  useLayoutEffect(openVoidStore, []);
  return <Modal className="voidModal theme-dark" size="dynamic" aria-label={t("hUfeUJ")} onClose={close}><VoidContent leave={close} /></Modal>;
}

