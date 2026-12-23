import { Children, createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, Heading, Text, Tooltip, type HeadingProps, type TextVariant } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { commerceAccount, guardCheckout, type GameShopTemplate } from "./data";
import { DecorativeBlock, LayoutButton, LayoutImage, layoutText, number, record, text, type Json } from "./ShopLayoutBlocks";
import "./shopLayout.css";

type Node = string | { block: string; props: Json; children: Node[] };
type RenderProduct = (skuId: string) => ReactNode;
interface Paging { perPage: number; truncate: boolean; top: boolean; scroll: boolean }

const PagingContext = createContext<Paging | undefined>(undefined);
const alignment: Record<string, string> = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch", between: "space-between", around: "space-around" };

const span = (value: unknown, fallback = 1) => Math.max(1, Math.min(6, Math.floor(number(value, fallback))));
const ids = (value: unknown) => Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

function camelKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (!record(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) =>
    [key.replaceAll(/_([a-z0-9])/g, (_, next: string) => next.toUpperCase()), key === "request_params" ? entry : camelKeys(entry)]));
}

function readNode(value: unknown): Node {
  if (typeof value === "string") return value;
  if (!record(value) || typeof value.block !== "string") throw new Error("Unreadable shop layout.");
  const { block, children, ...props } = value;
  return { block, props, children: children == null ? [] : (Array.isArray(children) ? children : [children]).map(readNode) };
}

export function readShopLayout(value: unknown): Node[] {
  const layout = camelKeys(value);
  if (!record(layout) || !Array.isArray(layout.children) || !layout.children.length) throw new Error("Empty shop layout.");
  return layout.children.map(readNode);
}

function readPaging(value: unknown): Paging | undefined {
  if (!record(value)) return;
  const perPage = Math.floor(number(value.perPage, 0));
  if (perPage < 1) return;
  return { perPage, truncate: value.paginationStrategy === "truncate", top: value.paginationPosition === "top", scroll: value.scrollToTop !== false };
}

function Paged({ paging, children, wrap }: { paging?: Paging; children: ReactNode; wrap?: (items: ReactNode) => ReactNode }) {
  const [page, setPage] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const items = Children.toArray(children);
  const pages = paging && !paging.truncate ? Math.ceil(items.length / paging.perPage) : 1;
  const current = Math.min(page, pages - 1);
  const shown = paging ? items.slice(current * paging.perPage, (current + 1) * paging.perPage) : items;
  function open(next: number) {
    setPage(next);
    if (paging?.scroll) anchor.current?.scrollIntoView({ behavior: "instant", block: "start" });
  }
  const pager = pages > 1 && <div className="shopLayout-pager">
    <Button variant="secondary" disabled={current === 0} onClick={() => open(current - 1)}>{t("13/7kX")}</Button>
    <Text variant="body-md/semibold">{current + 1} / {pages}</Text>
    <Button variant="secondary" disabled={current === pages - 1} onClick={() => open(current + 1)}>{t("PDTjLN")}</Button>
  </div>;
  return <>
    {pages > 1 && <div ref={anchor} className="shopLayout-anchor" aria-hidden />}
    {paging?.top && pager}{wrap ? wrap(shown) : shown}{!paging?.top && pager}
  </>;
}

function SkuList({ props, product }: { props: Json; product: RenderProduct }) {
  const inherited = useContext(PagingContext);
  return <Paged paging={readPaging(props.paginationOptions) ?? inherited}>{ids(props.skuIds).map(product)}</Paged>;
}

function stackStyle(props: Json): CSSProperties {
  const space = (value: unknown, fallback: number) => `var(--space-${number(value, fallback)})`;
  return {
    display: "flex", flexDirection: props.direction === "horizontal" ? "row" : "column", flexWrap: props.wrap === true ? "wrap" : undefined,
    gap: space(props.gap, 24), padding: space(props.padding, 0), alignItems: alignment[String(props.align)] ?? "stretch",
    justifyContent: alignment[String(props.justify)] ?? "flex-start", width: props.fullWidth === false ? undefined : "100%",
  };
}

function gridItem(columns: number, rows: number, children: ReactNode) {
  return <div className="shopLayout-item" style={{ "--col-span": columns, "--row-span": rows } as CSSProperties}>{children}</div>;
}

function useServerLayout(path: string, query: Record<string, string[]>) {
  const [layout, setLayout] = useState<Node[] | null>();
  const parameters = JSON.stringify(query);
  useEffect(() => {
    const scope = commerceAccount();
    let active = true;
    setLayout(undefined);
    api<unknown>("GET", path, undefined, JSON.parse(parameters)).then((value) => {
      guardCheckout(scope);
      if (active) setLayout(readShopLayout(value));
    }).catch(() => { if (active) setLayout(null); });
    return () => { active = false; };
  }, [path, parameters]);
  return layout;
}

function NestedLayout({ path, query, skeleton, product }: { path: string; query: Record<string, string[]>; skeleton: unknown; product: RenderProduct }) {
  const layout = useServerLayout(path, query);
  const nodes = layout === undefined && Array.isArray(skeleton) ? skeleton.filter((node) => typeof node === "string" || record(node) && typeof node.block === "string").map(readNode) : layout;
  return nodes?.map((node, index) => <Block key={index} node={node} product={product} />);
}

function nestedPath(kind: "layouts" | "templates", props: Json) {
  const tenant = text(props.tenantId), id = text(kind === "layouts" ? props.layoutId : props.templateId);
  return tenant && id ? `/${kind}/${encodeURIComponent(tenant)}/${encodeURIComponent(id)}` : undefined;
}

function requestQuery(value: unknown): Record<string, string[]> {
  if (!record(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => entry == null ? [] : [[key, (Array.isArray(entry) ? entry : [entry]).map(String)]]));
}

function Block({ node, product }: { node: Node; product: RenderProduct }) {
  if (typeof node === "string") return node;
  const { block, props } = node;
  const children = node.children.map((child, index) => <Block key={index} node={child} product={product} />);
  const skuId = text(props.skuId);
  switch (block) {
    case "Section": return <section style={{ alignSelf: "start", width: "100%", marginBlock: number(props.verticalMargin, 16), padding: number(props.padding, 0) }}>{children}</section>;
    case "NarrowContent": return <div className="shopLayout-narrow" style={{ paddingInline: Math.max(0, number(props.padding, 32)) }}>{children}</div>;
    case "FullBleedContent": return <div style={{ width: "100%", paddingInline: Math.max(0, number(props.padding, 0)) }}>{children}</div>;
    case "Stack": return <div style={stackStyle(props)}>{children}</div>;
    case "Grid": {
      const paging = readPaging(props.paginationOptions);
      return <PagingContext value={paging}><Paged paging={paging} wrap={(items) => <div className="shopLayout-gridContainer">
        <div className={`shopLayout-grid shopLayout-columns${span(props.columns, 3)}`}>{items}</div></div>}>{children}</Paged></PagingContext>;
    }
    case "GridItem": return gridItem(span(props.columns), span(props.rows), children);
    case "GridItemShopProductCard": return skuId ? props.auto === true ? product(skuId) : gridItem(span(props.columns), span(props.rows), product(skuId)) : null;
    case "ShopProductCard": return skuId ? product(skuId) : null;
    case "SkuList": return <SkuList props={props} product={product} />;
    case "SubLayout": case "SubTemplate": {
      const path = nestedPath(block === "SubLayout" ? "layouts" : "templates", props);
      return path ? <NestedLayout path={path} query={requestQuery(props.requestParams)} skeleton={props.skeleton} product={product} /> : null;
    }
    case "Image": return <LayoutImage src={props.src} />;
    case "Button": return <LayoutButton props={props} />;
    case "Tooltip": return <Tooltip text={layoutText(props.text)}><div>{children}</div></Tooltip>;
    case "Heading": return <Heading variant={text(props.variant) as HeadingProps["variant"]} color={text(props.color)}>{layoutText(props.content)}</Heading>;
    case "Text": return <Text variant={text(props.variant) as TextVariant | undefined} color={text(props.color)}>{layoutText(props.content)}</Text>;
    default: return <DecorativeBlock block={block} props={props}>{children}</DecorativeBlock>;
  }
}

export function ShopLayout({ template, applicationId, pageIndex, product, fallback }: {
  template: GameShopTemplate; applicationId: string; pageIndex: number; product: RenderProduct; fallback: ReactNode;
}) {
  const layout = useServerLayout(`/templates/${encodeURIComponent(template.tenant_id)}/${encodeURIComponent(template.template_id)}`,
    { application_id: [applicationId], page_index: [String(pageIndex)], locale: [getLocale()] });
  if (layout === null) return fallback;
  return layout?.map((node, index) => <Block key={index} node={node} product={product} />);
}
