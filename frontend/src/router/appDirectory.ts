import { snowflake } from "@/utils/snowflake";

export type DirectoryView =
  | { type: "home" }
  | { type: "category"; categoryId: number }
  | { type: "search"; query: string; categoryId: number; page: number }
  | { type: "application"; applicationId: string; section: "about" | "store"; skuId?: string; preview?: boolean };

const root = "/discovery/applications";
const legacyRoot = "/application-directory";

export function isDirectoryPath(path: string) {
  return /^\/(?:discovery\/applications|application-directory)(?:[/?#]|$)/.test(path);
}

function integer(value: string) {
  return /^(?:0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value));
}

export function directoryView(path: string): DirectoryView | undefined {
  const match = /^(\/discovery\/applications|\/application-directory)(?:\/([^/?#]+)(?:\/([^/?#]+)(?:\/([^/?#]+))?)?)?\/?(?:\?([^#]*))?(?:#.*)?$/.exec(path);
  if (!match) return;
  const [, base, item, section, skuId, search] = match;
  const legacy = base === legacyRoot;
  if (!item) return { type: "home" };
  if (item === "categories" && !legacy && section && !skuId && integer(section)) {
    return { type: "category", categoryId: Number(section) };
  }
  if (item === "search" && !section) {
    const params = new URLSearchParams(search);
    const query = params.get("q");
    const category = params.get("category_id");
    const page = legacy ? null : params.get("page");
    if (category != null && !integer(category) || page != null && (!integer(page) || page === "0")) return;
    if (legacy && category != null && query == null) return { type: "category", categoryId: Number(category) };
    if (query && /[\x00-\x1f\x7f\ufffd]/.test(query)) return;
    return { type: "search", query: query ?? "", categoryId: Number(category), page: Number(page ?? 1) };
  }
  if (!snowflake(item) || skuId && (section !== "store" || !snowflake(skuId))) return;
  const store = section === "store" || legacy && section === "premium";
  if (section && section !== "about" && section !== "images" && section !== "privacy" && !(legacy && section === "general") && !store) return;
  const view: DirectoryView = { type: "application", applicationId: item, section: store ? "store" : "about" };
  if (skuId) view.skuId = skuId;
  if (search && !(legacy && store) && new URLSearchParams(search).get("preview") === "true") view.preview = true;
  return view;
}

export function directoryPath(view: DirectoryView, includePreview = true): string {
  switch (view.type) {
    case "home": return root;
    case "category": return `${root}/categories/${view.categoryId}`;
    case "search": {
      const params = new URLSearchParams();
      if (view.query) params.set("q", view.query);
      if (view.categoryId !== 0) params.set("category_id", String(view.categoryId));
      if (view.page !== 1) params.set("page", String(view.page));
      return params.size ? `${root}/search?${params}` : `${root}/search`;
    }
    case "application": {
      let path = `${root}/${view.applicationId}`;
      if (view.section === "store") path += view.skuId ? `/store/${view.skuId}` : "/store";
      return includePreview && view.preview ? `${path}?preview=true` : path;
    }
  }
}
