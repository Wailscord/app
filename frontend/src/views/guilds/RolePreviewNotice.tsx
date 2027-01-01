import { useEffect, useRef, useState } from "react";
import { Checkbox, Popout, Scroller, SearchBar, Text, Tooltip } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { ArrowSmallLeftIcon, ChevronSmallDownIcon, CircleErrorIcon } from "@/icons";
import { routeGuildId, useRoute } from "@/router";
import { stopRolePreview, togglePreviewRole } from "@/stores/actions/rolePreview";
import { MAX_PUBLISHED_PRODUCTS } from "@/stores/actions/serverCreatorProducts";
import { MAX_TIERS } from "@/stores/actions/serverCreatorTiersPolicy";
import { useGuild } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { previewableRoles } from "@/stores/permission";
import { useRolePreview, type RolePreview } from "@/stores/rolePreview";
import { intToHex } from "@/utils/colors";
import { openGuildSettings } from "./settings";
import "./rolePreview.css";

const backLabels: Partial<Record<string, MessageKey>> = { subscriptions: "bRqiqa", onboarding: "qZpU3S", integrations: "k7LGdh" };

function RolePicker({ guildId, preview }: { guildId: string; preview: RolePreview }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  useGuild(guildId);
  useMember(guildId, preview.userId);
  const term = query.trim().toLocaleLowerCase();
  const roles = previewableRoles(guildId).filter((role) => (!preview.shop || role.id === guildId || role.tags?.subscription_listing_id) &&
    (!term || role.name.toLocaleLowerCase().includes(term) || role.id === term));
  return <div className="rolePreviewPicker" role="group" aria-label={t(preview.shop?.section === "subscriptions" ? "hZUCzd" : "/djIh7")}>
    <SearchBar query={query} onChange={setQuery} inputRef={search} placeholder={t("Sojqsr")} />
    <Scroller type="thin" className="rolePreviewOptions">
      {roles.map((role) => <Checkbox key={role.id} checked={role.id === guildId || preview.roleIds.includes(role.id)} disabled={role.id === guildId}
        onChange={() => togglePreviewRole(guildId, role.id)}>
        <span className="rolePreviewDot" style={{ backgroundColor: intToHex(role.colors?.primary_color ?? role.color) ?? "currentColor" }} />
        <Text tag="span" variant="body-md/normal" lineClamp={1}>{role.name}</Text>
      </Checkbox>)}
      {!roles.length && <Text variant="body-sm/normal" color="text-muted">{t("FVJt+8")}</Text>}
    </Scroller>
  </div>;
}

export function RolePreviewNotice() {
  const guildId = routeGuildId(useRoute());
  const preview = useRolePreview(guildId);
  if (!guildId || !preview) return null;
  const warning = preview.shop ? t("eummvd", { maxTiers: MAX_TIERS, maxProducts: MAX_PUBLISHED_PRODUCTS })
    : preview.newcomer ? t("mW4DUE") : undefined;
  const section = preview.shop?.section ?? preview.section ?? (preview.newcomer ? "onboarding" : "roles");
  const back = () => {
    stopRolePreview(guildId);
    openGuildSettings(guildId, section);
  };
  return <div className="notice_notice rolePreviewNotice">
    <button className="wc-focus-ring" onClick={back}><ArrowSmallLeftIcon size="sm" />{t(backLabels[section] ?? "MTIXhi")}</button>
    <div className="rolePreviewSummary">
      <span role="status">{t(preview.newcomer ? "0PHahI" : "vMlK8t", { numRoles: preview.roleIds.length })}</span>
      <Popout key={guildId} spacing={4} renderPopout={() => <RolePicker guildId={guildId} preview={preview} />}>
        <button className="wc-focus-ring">{t(preview.shop?.section === "subscriptions" ? "hZUCzd" : "/djIh7")}<ChevronSmallDownIcon size="sm" /></button>
      </Popout>
      {warning && <Tooltip text={warning}><span tabIndex={0} role="img" aria-label={warning}>
        <CircleErrorIcon size="xs" color="var(--yellow-300)" />
      </span></Tooltip>}
    </div>
    {preview.shop?.section !== "subscriptions" && <button className="wc-focus-ring" onClick={() => stopRolePreview(guildId)}>{t("R9GHya")}</button>}
  </div>;
}
