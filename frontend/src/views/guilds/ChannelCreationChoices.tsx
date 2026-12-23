import { useEffect, useRef, useState } from "react";
import { Button, FormItem, Select, Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t, tx } from "@/i18n";
import { KeyIcon, UnknownGameIcon } from "@/icons";
import type { StoreChannelSelection } from "@/stores/actions/channelCreation";
import { channelInviteGames, storeChannelApplications, type ChannelApplications, type ChannelProducts, type InviteGame } from "@/stores/actions/channelCreationChoices";
import { normalizeGameQuery } from "@/views/discoverGames/search";
import { gameAssetURL } from "@/views/gameProfile/media";
import { ToggleSetting } from "@/views/settings/ui";

export function useStoreChannelApplications(guildId: string, parentId: string | null, enabled: boolean) {
  const [apps, setApps] = useState<ChannelApplications | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setApps(undefined);
    if (!enabled) return;
    let mounted = true;
    void storeChannelApplications(guildId, parentId, () => mounted).then(
      result => { if (mounted) setApps(result); }, () => { if (mounted) setApps(null); },
    );
    return () => { mounted = false; };
  }, [guildId, parentId, enabled, attempt]);
  return { apps: enabled ? apps : undefined, retry: () => retry(n => n + 1) };
}

export function StoreChannelPicker({ apps, initialId, selection, onChange, disabled }: {
  apps: ChannelApplications; initialId?: string; selection?: StoreChannelSelection;
  onChange(value?: StoreChannelSelection): void; disabled: boolean;
}) {
  const [id, setId] = useState(() => apps.rows.find(row => row.value === initialId)?.value);
  const [beta, setBeta] = useState(false);
  const [attempt, retry] = useState(0);
  const [data, setData] = useState<ChannelProducts | null>();
  useEffect(() => {
    setBeta(false);
    setData(undefined);
    onChange(undefined);
    if (!id) return;
    let mounted = true;
    void apps.load(id).then(result => {
      if (!mounted) return;
      setData(result);
      if (result.skus.length === 1) onChange(result.select(result.skus[0].value, null));
    }, () => { if (mounted) setData(null); });
    return () => { mounted = false; };
  }, [apps, id, attempt, onChange]);
  const skuId = selection?.skuId;
  return <>
    <FormItem title={t("vPIW2L")}><Select value={id} placeholder={t("3XfCPX")} aria-label={t("vPIW2L")} options={apps.rows}
      onChange={value => { setId(value); onChange(undefined); }} disabled={disabled} /></FormItem>
    {id && <FormItem title={t("XNIWFj")}><Select value={skuId} placeholder={t(!data ? "lfzt24" : data.skus.length ? "QV60Uq" : "hKcgP5")}
      aria-label={t("XNIWFj")} options={data?.skus ?? []} disabled={disabled || !data?.skus.length}
      onChange={sku => onChange(data?.select(sku, selection?.branchId ?? null))} /></FormItem>}
    {data === null && <div role="alert">{t("Sd9D/R")} <Button variant="secondary" size="small" onClick={() => retry(n => n + 1)}>{t("w3ND8L")}</Button></div>}
    {data && data.branches.length > 0 && <>
      <ToggleSetting title={<span className="channelCreate-label"><KeyIcon size="sm" />{t("3e9mH5")}</span>} value={beta} disabled={disabled || !skuId}
        subtitle={tx("UVXL1R", { devPortalUrl: "https://discord.com/developers/docs/game-and-server-management/alpha-and-beta-testing" })}
        onChange={value => { setBeta(value); if (skuId) onChange(data.select(skuId, null)); }} />
      {beta && <FormItem title={t("o7DqF3")}><Select value={selection?.branchId} placeholder={t("Sw7pHF")} aria-label={t("o7DqF3")}
        options={data.branches} disabled={disabled || !skuId} onChange={branch => { if (skuId) onChange(data.select(skuId, branch)); }} /></FormItem>}
    </>}
  </>;
}

export function ChannelGamePicker({ guildId, parentId, game, disabled, onChange }: {
  guildId: string; parentId: string | null; game?: InviteGame; disabled: boolean; onChange(game?: InviteGame): void;
}) {
  const last = useRef(0);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; games?: InviteGame[] }>();
  useEffect(() => {
    if (!query || disabled) return;
    let mounted = true;
    const timer = window.setTimeout(() => {
      last.current = Date.now();
      void channelInviteGames(guildId, parentId, query, () => mounted).then(
        games => { if (mounted) setResult({ query, games }); }, () => { if (mounted) setResult({ query }); },
      );
    }, Math.min(200, Math.max(0, last.current + 500 - Date.now())));
    return () => { mounted = false; clearTimeout(timer); };
  }, [query, guildId, parentId, disabled]);
  const games = result?.query === query ? result.games : undefined;
  const label = t("2wS18o");
  return <FormItem title={label}>
    <SearchableSelect label={label} value={game?.id ?? ""} text={game?.name ?? t("Mbd4OZ")} placeholder={t("Mbd4OZ")} disabled={disabled}
      onQueryChange={input => setQuery(normalizeGameQuery(input))} onChange={id => onChange(games?.find(row => row.id === id) ?? game)}
      options={() => {
        const rows = games ?? [];
        return (game && !rows.some(row => row.id === game.id) ? [...rows, game] : rows).map(row => {
          const src = gameAssetURL(row.id, row.icon, 24);
          return { value: row.id, label: <span className="channelCreate-label">{src ? <img alt="" src={src} width={24} height={24} />
            : <UnknownGameIcon size="sm" />}<bdi>{row.name}</bdi></span> };
        });
      }} />
    {query && !games?.length && <Text variant="body-sm/normal" color="text-muted" role="status">
      {t(result?.query !== query ? "lfzt24" : games ? "fAW3z4" : "Sd9D/R")}
    </Text>}
  </FormItem>;
}
