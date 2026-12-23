import { lazy, useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from "react";
import { Button, Scroller, Text } from "@/components/common";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { AppsIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { backFromApps, openApps, type DirectoryView } from "@/router";
import { useTabScroll } from "@/router/tabScroll";
import { DirectoryHeader, DiscoveryMenu } from "@/screens/AppShell/DiscoveryHeader";
import { DiscoveryPages } from "@/screens/AppShell/DiscoveryPages";
import { useDirectoryCategories, useDirectoryCollections, useDirectoryGuildIds, useDirectorySearch, type DirectoryCategory } from "@/stores/appDirectory";
import { useLurkingStore } from "@/stores/lurking";
import { AppGrid, DirectoryError, Loading } from "./AppCard";
import { useDirectoryAccess } from "./usePublicApp";
import "./directory.css";

const ApplicationProfile = lazy(() => import("./ApplicationProfile"));
const descriptions: Record<number, MessageKey> = { 4: "3m9Egb", 6: "VJRr3Y", 8: "Uv7mFd", 9: "TEK9Ax", 10: "lfBt2T" };

function Featured() {
  const locale = useLocale();
  const { data, error, loading } = useDirectoryCollections();
  const access = useDirectoryAccess(data);
  const help = `https://support-apps.discord.com/hc/${locale.toLowerCase()}/articles/26592957841303-How-to-Discover-and-Add-Apps`;
  return <div className="apps-featured">
    {error || access.error ? <DirectoryError /> : <Loading busy={loading || access.loading}>{data?.map((row) => {
      const apps = access.visible(row.applications);
      return apps?.length ? <section key={row.id}>
        <Text tag="h2" variant="heading-lg/semibold" color="text-strong">{row.title}</Text>
        <AppGrid applications={apps} showCategory />
      </section> : null;
    })}</Loading>}
    <footer className="apps-help"><div>
      <Text variant="heading-lg/semibold" color="text-strong">{t("kw8/Ec")}</Text>
      <Text variant="body-xs/normal" color="text-default">{t("GZoV1O")}</Text>
    </div><Button variant="secondary" aria-label={t("xx5Sug", { sectionTitle: t("kw8/Ec"), sectionBody: t("GZoV1O") })}
      onClick={() => openContentLink(help)}>{t("Ye51oT")}</Button></footer>
  </div>;
}

function showHeader(node: HTMLDivElement, scrollTop: number) {
  node.parentElement?.style.setProperty("--discovery-scroll", String(Math.min(1, scrollTop / 100)));
}

function trackScroll({ currentTarget }: UIEvent<HTMLDivElement>) {
  showHeader(currentTarget, currentTarget.scrollTop);
}

function Browse({ category }: { category?: DirectoryCategory }) {
  const scroller = useRef<HTMLDivElement>(null);
  const description = category ? descriptions[category.id] : "XxFts9";
  useLayoutEffect(() => {
    if (scroller.current) showHeader(scroller.current, 0);
  }, []);
  useTabScroll(scroller);
  return <Scroller ref={scroller} type="auto" className="discovery-scroller apps-content" onScroll={trackScroll}>
    <div className="discovery-hero"><div>
      <div role="heading" aria-level={1} className="display-lg">{category?.name ?? tx("kEcZ97")}</div>
      {description && <Text variant="body-md/medium" color="text-muted">{t(description)}</Text>}
    </div></div>
    <div className="discovery-content">
      {category ? <Category id={category.id} reset={() => scroller.current?.scrollTo({ top: 0 })} /> : <Featured />}
    </div>
  </Scroller>;
}

function Page({ query, categoryId, page, onChange, showCategory, children }: {
  query: string; categoryId: number; page: number; onChange: (page: number) => void; showCategory?: boolean; children?: ReactNode;
}) {
  const { data, loading, error } = useDirectorySearch(query, categoryId, page);
  const [previous, setPrevious] = useState(data);
  if (!loading && previous !== data) setPrevious(data);
  const visible = loading ? data ?? previous : data;
  const access = useDirectoryAccess(visible?.applications);
  if (error || access.error) return <DirectoryError />;
  const apps = access.visible(visible?.applications);
  const busy = loading || access.loading;
  return <>
    <Loading busy={busy}>
      {apps?.length ? <AppGrid applications={apps} showCategory={showCategory} /> : !busy && (children ??
        <div className="apps-empty" role="status"><Text variant="heading-xl/semibold" color="text-strong">{t("FVJt+8")}</Text></div>)}
    </Loading>
    {visible && <DiscoveryPages current={page} last={Math.min(100, visible.pages)} onChange={onChange} />}
  </>;
}

function Category({ id, reset }: { id: number; reset: () => void }) {
  const [page, setPage] = useState(1);
  return <div className="apps-category">
    <Page query="" categoryId={id} page={page} onChange={(next) => { setPage(next); reset(); }} />
  </div>;
}

function search(query: string, categoryId = 0, page = 1) {
  openApps({ type: "search", query, categoryId, page });
}

type SearchView = Extract<DirectoryView, { type: "search" }>;
function Results({ view, categories }: { view: SearchView; categories: DirectoryCategory[] }) {
  const { query, categoryId, page } = view;
  const locale = useLocale();
  const totals = useDirectorySearch(query).data;
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [query, categoryId, page]);
  const filters = [{ id: 0, name: t("E407b7"), count: totals?.counts[0] ?? totals?.count ?? 0 }];
  for (const { id, name } of categories) {
    const count = totals?.counts[id];
    if (count) filters.push({ id, name, count });
  }
  const categoryName = categories.find((category) => category.id === categoryId)?.name;
  return <div className="apps-results">
    <Scroller ref={scroller} type="auto" className="discovery-scroller apps-content">
      <div className="discovery-content apps-searchContent">
        <div className="apps-filterTop"><Text variant="body-sm/medium" color="text-subtle">{t("f09BQJ")}</Text>
          <DiscoveryMenu items={filters} selected={categoryId} filterLabel={t("WHdCwR")} onSelect={(id) => search(query, id)} />
        </div>
        <Page query={query} categoryId={categoryId} page={page} showCategory onChange={(next) => search(query, categoryId, next)}>
          <div className="apps-empty" role="status">
            <Text variant="heading-xl/semibold" color="text-strong">{categoryName ? t("FjCaNB", { categoryName }) : t("FVJt+8")}</Text>
            <Text variant="body-md/normal" color="text-default">{categoryId ? tx("JaLoFF", {
              $link: (children, key) => <button key={key} className="discovery-all" onClick={() => search(query)}>{children}</button>,
            }) : t("GXiMta")}</Text>
          </div>
        </Page>
      </div>
    </Scroller>
    <aside className="apps-filterSide" aria-label={t("WHdCwR")}>{filters.map(({ id, name, count }) =>
      <button key={id} aria-pressed={id === categoryId} onClick={() => search(query, id)}>
        <Text variant="body-sm/medium" lineClamp={1} color="text-strong">{name}</Text>
        <Text variant="body-sm/normal" color="text-muted">{count.toLocaleString(locale)}</Text>
      </button>)}</aside>
  </div>;
}

export default function DiscoverApps({ view }: { view: DirectoryView }) {
  const { data: categories = [] } = useDirectoryCategories();
  const session = useLurkingStore((s) => s.generation);
  const locale = useLocale();
  const mutual = useDirectoryGuildIds(view.type === "application" ? view.applicationId : undefined);
  if (view.type === "application") return <ApplicationProfile key={view.applicationId} view={view} mutual={mutual} />;
  const category = view.type !== "home" ? categories.find((item) => item.id === view.categoryId) : undefined;
  const searching = view.type === "search";
  const title = searching ? view.query ? t("zHdzqW", { query: view.query }) : t("Qhj5Br", { categoryName: category?.name ?? t("E407b7") }) : undefined;
  const tab = searching ? 0 : category?.id ?? 0;
  return <div className="apps-directory" key={`${session}:${locale}`}>
    <DirectoryHeader key={searching ? `q:${view.query}` : "tabs"} icon={<AppsIcon size="md" />} label={t("bGwCoR")}
      tabs={[{ id: 0, name: t("ijDDwz") }, ...categories]} tab={tab} submitted={searching ? view.query : undefined} title={title}
      onBack={backFromApps} onSelect={(categoryId) => openApps({ type: "category", categoryId })} onSubmit={search} />
    {searching ? <Results view={view} categories={categories} /> : <Browse key={tab} category={category} />}
  </div>;
}
