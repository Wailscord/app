import { useState } from "react";
import { Button, EmptyState, SearchBar, Spinner, Text } from "@/components/common";
import { PuzzlePieceIcon, RefreshIcon, StarOutlineIcon } from "@/icons";
import type { CatalogEntry, ExtensionCatalog, ExtensionInfo } from "@/platform/types";
import { formatElapsed } from "@/utils/dates";
import { FeaturedStar, RepoLink } from "./ExtensionCard";
import { downloadSize, extensionKey, searchCatalog } from "./extensionForm";

export interface CatalogProps {
  catalog?: ExtensionCatalog;
  loading: boolean;
  installed: ExtensionInfo[];
  busy: string | null;
  onInstall: (entry: CatalogEntry) => void;
  onRefresh: () => void;
}

function Offer({ entry, info, busy, onInstall }: { entry: CatalogEntry; info?: ExtensionInfo; busy: string | null; onInstall: (entry: CatalogEntry) => void }) {
  const { id, name, version, description } = entry.manifest;
  const elsewhere = info != null && info.repo?.toLowerCase() !== entry.repo.toLowerCase();
  return <section className="extensionCard" aria-label={name}>
    <div className="extensionHeader">
      <PuzzlePieceIcon size="lg" color="var(--icon-muted)" />
      <div className="extensionHeading">
        <div className="extensionName">
          {entry.featured && <FeaturedStar />}
          <Text variant="body-md/semibold" color="text-strong">{name}</Text>
          <Text variant="body-sm/normal" color="text-muted">{version}</Text>
        </div>
        <Text variant="body-sm/normal" color="text-muted" className="extensionSource">
          <RepoLink repo={entry.repo} path={entry.path} />
          <span className="extensionStars" aria-label={`${entry.stars} stars on GitHub`}><StarOutlineIcon size="xxs" color="currentColor" />{entry.stars}</span>
        </Text>
      </div>
      <Button size="small" variant={info ? "secondary" : "brand"} disabled={info != null || !!entry.problem || busy != null} submitting={busy === extensionKey(entry.repo, id)} onClick={() => onInstall(entry)}>
        {info ? "Installed" : "Install"}
      </Button>
    </div>
    <Text variant="body-sm/normal" color="text-subtle">{description || entry.description}</Text>
    {entry.problem ? <Text variant="body-sm/normal" color="text-feedback-warning">{entry.problem}</Text>
      : elsewhere ? <Text variant="body-sm/normal" color="text-muted">You have an extension with the same ID from another source.</Text>
        : entry.size != null && !info && <Text variant="body-xs/normal" color="text-muted">{downloadSize(entry.size)}</Text>}
  </section>;
}

export function Catalog({ catalog, loading, installed, busy, onInstall, onRefresh }: CatalogProps) {
  const [query, setQuery] = useState("");
  const entries = searchCatalog(catalog?.entries ?? [], query);
  return <div className="extensionCatalog">
    <div className="extensionSearch">
      <SearchBar query={query} onChange={setQuery} placeholder="Search extensions" aria-label="Search extensions" />
      <Button variant="secondary" size="small" icon={RefreshIcon} submitting={loading && catalog != null} onClick={onRefresh}>Refresh</Button>
    </div>
    {catalog?.error && <Text role="alert" color="text-feedback-warning">{catalog.error}</Text>}
    {!catalog && <div className="extensionLoading"><Spinner /></div>}
    {entries.map((entry) => <Offer key={extensionKey(entry.repo, entry.manifest.id)} entry={entry} info={installed.find((e) => e.manifest.id === entry.manifest.id)} busy={busy} onInstall={onInstall} />)}
    {catalog && entries.length === 0 && <EmptyState title="No extensions found">{query ? "Try another search." : "Check your connection and refresh."}</EmptyState>}
    {catalog && <Text variant="body-xs/normal" color="text-muted">
      From GitHub repositories with the topic <code>wailscord-extension</code>. Checked {formatElapsed(catalog.fetchedAt)}.
    </Text>}
  </div>;
}
