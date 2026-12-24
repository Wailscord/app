import { Fragment, useState, type ReactNode } from "react";
import { Button, EmptyState, SearchBar, Spinner, Text } from "@/components/common";
import { PuzzlePieceIcon, RefreshIcon } from "@/icons";
import type { CatalogEntry, ExtensionCatalog, ExtensionFlag, ExtensionInfo } from "@/platform/types";
import { formatElapsed } from "@/utils/dates";
import { FeaturedStar, RepoLink, Stars } from "./ExtensionCard";
import { FlagBadge, FlagReason } from "./ExtensionFlags";
import { extensionKey, flagFor, searchCatalog, sizeLabel } from "./extensionForm";

export interface CatalogProps {
  catalog?: ExtensionCatalog;
  loading: boolean;
  installed: ExtensionInfo[];
  busy: string | null;
  onInstall: (entry: CatalogEntry) => void;
  onRefresh: () => void;
  renderInstalled: (info: ExtensionInfo) => ReactNode;
}

function Offer({ entry, taken, flag, busy, onInstall }: { entry: CatalogEntry; taken: boolean; flag?: ExtensionFlag; busy: string | null; onInstall: (entry: CatalogEntry) => void }) {
  const { id, name, version, description } = entry.manifest;
  return <section className="extensionCard" aria-label={name}>
    <div className="extensionHeader">
      <PuzzlePieceIcon size="lg" color="var(--icon-muted)" />
      <div className="extensionHeading">
        <div className="extensionName">
          {entry.featured && !flag && <FeaturedStar />}
          <Text variant="body-md/semibold" color="text-strong">{name}</Text>
          <Text variant="body-sm/normal" color="text-muted">{version}</Text>
          {flag && <FlagBadge flag={flag} />}
        </div>
        <Text variant="body-sm/normal" color="text-muted" className="extensionSource">
          <RepoLink repo={entry.repo} path={entry.path} />
          <Stars count={entry.stars} />
          {entry.size != null && <span>{sizeLabel(entry.size)}</span>}
        </Text>
      </div>
      <Button size="small" disabled={taken || !!entry.problem || busy != null} submitting={busy === extensionKey(entry.repo, id)} onClick={() => onInstall(entry)}>Install</Button>
    </div>
    <FlagReason flag={flag} />
    <Text variant="body-sm/normal" color="text-subtle">{description || entry.description}</Text>
    {entry.problem ? <Text variant="body-sm/normal" color="text-feedback-warning">{entry.problem}</Text>
      : taken && <Text variant="body-sm/normal" color="text-muted">You have an extension with the same ID from another source.</Text>}
  </section>;
}

export function Catalog({ catalog, loading, installed, busy, onInstall, onRefresh, renderInstalled }: CatalogProps) {
  const [query, setQuery] = useState("");
  const entries = searchCatalog(catalog?.entries ?? [], query);
  return <div className="extensionCatalog">
    <div className="extensionSearch">
      <SearchBar query={query} onChange={setQuery} placeholder="Search extensions" aria-label="Search extensions" />
      <Button variant="secondary" size="small" icon={RefreshIcon} submitting={loading && catalog != null} onClick={onRefresh}>Refresh</Button>
    </div>
    {catalog?.error && <Text role="alert" color="text-feedback-warning">{catalog.error}</Text>}
    {!catalog && <div className="extensionLoading"><Spinner /></div>}
    {entries.map((entry) => {
      const key = extensionKey(entry.repo, entry.manifest.id);
      const info = installed.find((e) => e.manifest.id === entry.manifest.id);
      if (info && extensionKey(info.repo, info.manifest.id) === key) return <Fragment key={key}>{renderInstalled(info)}</Fragment>;
      return <Offer key={key} entry={entry} taken={info != null} flag={flagFor(catalog?.flags ?? [], entry.repo, entry.manifest.id)} busy={busy} onInstall={onInstall} />;
    })}
    {catalog && entries.length === 0 && <EmptyState title="No extensions found">{query ? "Try another search." : "Check your connection and refresh."}</EmptyState>}
    {catalog && <Text variant="body-xs/normal" color="text-muted">
      From GitHub repositories with the topic <code>wailscord-extension</code>. Checked {formatElapsed(catalog.fetchedAt)}.
    </Text>}
  </div>;
}
