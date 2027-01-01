import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Checkbox, Popout, RadioGroup, Scroller, SearchBar, Spinner, TabBar, Text, Heading } from "@/components/common";
import { useHook } from "@/extensions/hooks";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { ChevronLargeDownIcon, FiltersHorizontalIcon, OrbsIcon, QuestsIcon } from "@/icons";
import { navigate } from "@/router";
import { useTabScroller } from "@/router/tabScroll";
import { DiscoveryContent, dismissDiscoveryContent } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { useOrbBalance } from "@/stores/orbs";
import { activeQuestSeries, fetchQuestHero, fetchQuests, getActiveQuestHero, useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { useUserSettingsStore } from "@/stores/userSettings";
import { ClaimedQuests } from "@/views/quests/ClaimedQuests";
import { filterQuests, questFilters, type Quest, type QuestFilter, type QuestSort } from "@/views/quests/data";
import { plainInstruction } from "@/views/quests/instructions";
import { OrbWallet } from "@/views/quests/OrbWallet";
import { DefaultBanner, QuestHeroBanner } from "@/views/quests/QuestHero";
import { useNow } from "@/views/quests/QuestParts";
import { QuestSeriesShelf } from "@/views/quests/QuestSeriesShelf";
import { QuestTile, tileId } from "@/views/quests/QuestTile";
import { openReward } from "@/views/quests/rewards";
import { markDiscovered, questSections, readDiscovered } from "@/views/quests/sections";
import { QuestContent, hasNitro, useLayoutTweak, useTileLayout } from "@/views/quests/state";
import { settingError } from "@/views/settings/prefs";
import { Carousel } from "./Carousel";
import "@/views/quests/quests.css";

const HIGHLIGHT_MS = 4000;
const filterLabels: Record<QuestFilter, MessageKey> = { task_play: "1nJR4p", task_video: "e0iISA", reward_virtual_currency: "ElYQFS", reward_collectible: "Jg17Ut", reward_in_game: "O/J2kr" };
const filterGroups: { heading: MessageKey; filters: QuestFilter[] }[] = [
  { heading: "vjLqAU", filters: questFilters.filter((filter) => filter.startsWith("reward_")) },
  { heading: "Hufmss", filters: questFilters.filter((filter) => filter.startsWith("task_")) },
];
const sortLabels: Record<QuestSort, MessageKey> = { suggested: "gBfXPZ", most_recent: "K6oEu2", expiring_soon: "IB22n3", recently_enrolled: "BB+2tX" };
type Update = (changes: Record<string, string | null>) => void;

function SortControl({ sort, update }: { sort: QuestSort; update: Update }) {
  return <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <div className="quest-control-popout" role="dialog" aria-label={t("tZXJIS")}>
    <Text variant="body-sm/semibold" color="text-subtle">{t("tZXJIS")}</Text>
    <RadioGroup aria-label={t("tZXJIS")} value={sort} onChange={(value) => { update({ sort: value }); closePopout(); }}
      options={(Object.keys(sortLabels) as QuestSort[]).map((value) => ({ value, label: t(sortLabels[value]) }))} />
  </div>}>
    <Button size="small" variant="secondary" icon={ChevronLargeDownIcon} iconPosition="end" aria-label={t("lPlIMo", { selected: t(sortLabels[sort]) })}>{t(sortLabels[sort])}</Button>
  </Popout>;
}
function FilterControl({ filters, update }: { filters: QuestFilter[]; update: Update }) {
  const toggle = (filter: QuestFilter) => {
    const next = filters.includes(filter) ? filters.filter((entry) => entry !== filter) : [...filters, filter];
    update({ filter: next.join(",") || null });
  };
  return <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <div className="quest-control-popout" role="dialog" aria-label={t("CEfkXl", { numSelectedFilters: 0 })}>
    {filterGroups.map(({ heading, filters: options }) => <fieldset key={heading}><legend><Text variant="body-sm/semibold" color="text-subtle">{t(heading)}</Text></legend>
      {options.map((filter) => <Checkbox key={filter} checked={filters.includes(filter)} onChange={() => toggle(filter)}>{t(filterLabels[filter])}</Checkbox>)}</fieldset>)}
    <Button fullWidth size="small" variant="secondary" onClick={() => { update({ filter: null }); closePopout(); }}>{t("VkKicb")}</Button>
  </div>}>
    <Button size="small" variant="secondary" icon={FiltersHorizontalIcon} iconPosition="end">{t("CEfkXl", { numSelectedFilters: filters.length })}</Button>
  </Popout>;
}

interface PageProps { quests: Quest[]; highlighted: string | null }
function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="quest-empty"><Text tag="h2" variant="heading-xl/semibold" color="text-strong">{title}</Text><Text variant="body-md/normal" color="text-subtle">{children}</Text></div>;
}
function QuestGrid({ quests, highlighted, sort, filters, update }: PageProps & { sort: QuestSort; filters: QuestFilter[]; update: Update }) {
  return <>
    <div className="quest-heading"><Text tag="h2" variant="heading-lg/medium" color="text-strong">{t("giYD00")}</Text><div><SortControl sort={sort} update={update} /><FilterControl filters={filters} update={update} /></div></div>
    {quests.length ? <div className="quest-grid">{quests.map((quest) => <QuestTile key={quest.id} quest={quest} highlighted={highlighted === quest.id} />)}</div>
      : filters.length ? <Empty title={t("PBfFnx")}>{tx("LdYS1H", { $link: (children, key) => <button key={key} className="anchor anchorUnderlineOnHover" onClick={() => update({ filter: null })}>{children}</button> })}</Empty>
        : <Empty title={t("NqFP6z")}>{t("LhD4yH")}</Empty>}
  </>;
}
function QuestSectionList({ quests, highlighted, now, discovered }: PageProps & { now: number; discovered: ReadonlyMap<string, number> }) {
  const sections = questSections(quests, getActiveQuestHero(now), discovered, now), wide = useLayoutTweak() === 2;
  const target = highlighted && sections.findLast((section) => section.quests.some((quest) => quest.id === highlighted))?.id;
  if (!sections.length) return <Empty title={t("NqFP6z")}>{t("LhD4yH")}</Empty>;
  return <div className="quest-sections" data-wide={wide}>{sections.map(({ id, title, quests: rows }) => <section key={id}>
    <Heading level={2} variant="heading-lg/semibold">{t(title)}</Heading>
    <Carousel className="quest-carousel" variant="secondary">{rows.map((quest) => <QuestTile key={quest.id} quest={quest} featured={id === "featured"} highlighted={target === id && highlighted === quest.id} id={`${tileId(quest.id)}-${id}`} />)}</Carousel>
  </section>)}</div>;
}
function SearchResults({ quests, highlighted }: PageProps) {
  return <><Text tag="h2" variant="heading-lg/medium" color="text-strong">{t("giYD00")} ({quests.length})</Text>
    {quests.length ? <div className="quest-grid">{quests.map((quest) => <QuestTile key={quest.id} quest={quest} highlighted={highlighted === quest.id} />)}</div>
      : <Empty title={t("Xe+fJM")}>{t("Tc/Ndl")}</Empty>}</>;
}

function useDeepLink(questId: string | null | undefined, ready: boolean, available: ReadonlySet<string>, replacements: ReadonlyMap<string, string>) {
  const [highlighted, setHighlighted] = useState<string | null>(null), handled = useRef<string | null>(null), timer = useRef<number>(undefined);
  function reveal(id: string) {
    const target = available.has(id) ? id : replacements.get(id);
    if (!target || !available.has(target)) return void showToast(t("5ABf1w"), { kind: "error" });
    markDiscovered(target);
    setHighlighted(target);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!questId) { handled.current = null; return; }
    if (!ready || handled.current === questId) return;
    handled.current = questId;
    reveal(questId);
  });
  useLayoutEffect(() => {
    if (!highlighted) return;
    const tile = document.querySelector<HTMLElement>(".quest-tile-highlight");
    tile?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    tile?.focus({ preventScroll: true });
  }, [highlighted]);
  return { highlighted, reveal };
}

function WalletButton({ onQuests }: { onQuests: () => void }) {
  const { balance } = useOrbBalance();
  const toNitro = ({ section, perk }: { section?: string; perk?: string }) => {
    const params = new URLSearchParams({ ...(section && { section }), ...(perk && { perk }) });
    navigate(`/store${params.size ? `?${params}` : ""}`);
  };
  return <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <OrbWallet onClose={closePopout} onNavigateToQuests={onQuests} onNavigateToNitro={toNitro} />}>
    <Button variant="secondary" size="small" icon={OrbsIcon} aria-label={t("XKj5L9")}>{balance == null ? t("J+vlIR") : new Intl.NumberFormat(getLocale()).format(balance)}</Button>
  </Popout>;
}

function useQuestData() {
  const session = useLurkingStore(), user = useCurrentUser(), settings = useUserSettingsStore((state) => state.v), online = !!user && session.connected && !!session.sessionId;
  useEffect(() => { void dismissDiscoveryContent(DiscoveryContent.QUEST_HOME_ENTRYPOINT_ONBOARDING).catch(settingError); }, [user?.id, settings]);
  useEffect(() => {
    if (!online) return;
    void fetchQuests().catch(() => undefined);
    void fetchQuestHero().catch(() => undefined);
  }, [user?.id, session.generation, online]);
  return online;
}

export function QuestHome({ questId, search = "" }: { questId?: string | null; search?: string }) {
  const scroller = useTabScroller(), online = useQuestData(), state = useQuestStore(), user = useCurrentUser(), now = useNow(30_000);
  const tweak = useLayoutTweak(), sectioned = useTileLayout().search || tweak > 0, [query, setQuery] = useState("");
  const params = new URLSearchParams(search), claimedTab = params.get("tab") === "claimed", sortValue = params.get("sort") ?? "";
  const sort: QuestSort = Object.hasOwn(sortLabels, sortValue) ? sortValue as QuestSort : "suggested";
  const filters = params.getAll("filter").flatMap((value) => value.split(",")).filter((value): value is QuestFilter => questFilters.includes(value as QuestFilter));
  const update: Update = (changes) => {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries({ quest_id: null, ...changes })) if (value == null) next.delete(key); else next.set(key, value);
    navigate(`/quest-home${next.size ? `?${next}` : ""}`);
  };
  const showTab = (tab: string) => { setQuery(""); navigate(tab === "claimed" ? "/quest-home?tab=claimed" : "/quest-home"); };
  const eligible = useHook("quests.list", [...state.quests.values()].filter((quest) => state.eligible.has(quest.id) || quest.user_status?.claimed_at)) as Quest[];
  const all = filterQuests(eligible, "all", [], "suggested", "", now), searching = sectioned && query.trim() !== "";
  const { highlighted, reveal } = useDeepLink(questId, state.loaded, new Set(all.map((quest) => quest.id)), state.replacements);
  const hero = getActiveQuestHero(now), series = claimedTab || searching ? null : activeQuestSeries(now);
  const open = (id: string) => { if (filters.length || sort !== "suggested") update({ filter: null, sort: null }); reveal(id); };
  return <div className="quest-home">
    <header className="quest-home-header"><QuestsIcon size="md" aria-hidden /><h1 className="hiddenVisually">{t("JALI2K")}</h1>
      <TabBar selected={claimedTab ? "claimed" : "all"} onSelect={showTab} items={[{ id: "all", label: t(sectioned ? "Jt6u7B" : "0SzXmi") }, { id: "claimed", label: t(sectioned ? "3TVY/R" : "zyNYNB") }]} />
      <div className="quest-home-tools">{sectioned && <SearchBar size="sm" query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("y10TI2")} aria-label={t("y10TI2")} />}
        <WalletButton onQuests={() => showTab("all")} /></div>
    </header>
    <Scroller ref={scroller} className="quest-home-scroll" fade><div className="quest-home-content">
      {!claimedTab && !searching && (hero ? <QuestHeroBanner hero={hero} quests={state.quests} series={!!series} onOpen={open} /> : state.heroFetchedAt != null && <DefaultBanner />)}
      {series && <QuestSeriesShelf key={`${series.hero.id}:${series.reward.id}`} series={series} now={now} taskLabel={(quest) => plainInstruction(quest, hasNitro(user))} openReward={() => openReward(series.reward, QuestContent.Home, series)} />}
      {!online ? <Empty title={t("k4z4er")}>Connect to Discord to use Quests.</Empty>
        : state.error ? <div className="quest-empty" role="alert"><Text variant="body-md/normal">{t("xSCvBf")}</Text><Button onClick={() => void fetchQuests().catch(() => undefined)}>{t("H0vjGc")}</Button></div>
        : !state.loaded ? <div className="quest-loading" role="status" aria-label={t("ZTNur7")}><Spinner /></div>
        : searching ? <SearchResults highlighted={highlighted} quests={filterQuests(eligible, "all", [], "suggested", query, now)} />
        : claimedTab ? <ClaimedQuests quests={eligible.filter((quest) => quest.user_status?.claimed_at).sort((a, b) => (b.user_status?.claimed_at ?? "").localeCompare(a.user_status?.claimed_at ?? ""))} onShowAll={() => showTab("all")} />
        : sectioned ? <QuestSectionList quests={all} highlighted={highlighted} now={now} discovered={readDiscovered(now)} />
        : <QuestGrid quests={filterQuests(eligible, "all", filters, sort, "", now)} highlighted={highlighted} sort={sort} filters={filters} update={update} />}
    </div></Scroller>
  </div>;
}
