import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Button, ConfirmModal, ContextMenu, Text, openContextMenu, type MenuEntry, Tooltip } from "@/components/common";
import type { Role } from "@/discord/types";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ArrowSmallRightIcon, CopyIcon, IdIcon, MoreHorizontalIcon, TrashIcon } from "@/icons";
import { getRole, isDeveloperMode, useGuild, useUserSetting } from "@/stores";
import { duplicateRole } from "@/stores/actions/duplicateRole";
import { deleteRole, saveRole, saveRoleOrder } from "@/stores/actions/roles";
import { copyText } from "@/views/menus/shared";

export interface RoleChanges {
  duplicate: (role: Role) => void;
  remove: (role: Role) => void;
  full: boolean;
}

interface Actions {
  guildId: string;
  role: Role;
  changes?: RoleChanges;
  preview?: () => void;
}

function RoleActions({ guildId, role, changes, preview, close }: Actions & { close: () => void }) {
  const extensions = useExtensionMenuItems("role", { guildId, role });
  const developer = useUserSetting(isDeveloperMode);
  const items: MenuEntry[] = [];
  if (changes) items.push({ type: "item", id: "duplicate-role", label: t("7gEVxQ"), icon: CopyIcon,
    action: () => changes.duplicate(role), disabled: changes.full });
  if (preview) items.push({ type: "item", id: "preview-role", label: t("arFPfJ"), icon: ArrowSmallRightIcon, action: preview });
  items.push(...extensions);
  if (developer) items.push({ type: "item", id: "copy-role-id", label: t("sMsaLg"), icon: IdIcon, action: () => copyText(role.id) });
  if (changes) items.push({ type: "separator" }, { type: "item", id: "delete-role", label: t("oyYWHE"), icon: TrashIcon,
    color: "danger", action: () => changes.remove(role) });
  const empty = !items.length;
  useEffect(() => { if (empty) close(); }, [empty, close]);
  return empty ? null : <ContextMenu aria-label={t("337Ja9")} onClose={close} items={items} />;
}

export function roleMenu(actions: Actions) {
  return (event: MouseEvent) => openContextMenu(event, (close) => <RoleActions {...actions} close={close} />);
}

export function RoleOptions({ menu, role, disabled }: { menu: (event: MouseEvent) => void; role: Role; disabled: boolean }) {
  return <Tooltip text={t("UKOtz+")} shouldShow={!disabled} labelChild={false}><Button variant="secondary" icon={MoreHorizontalIcon} aria-haspopup="menu"
    aria-label={`${t("UKOtz+")} ${role.name}`} disabled={disabled} onClick={menu} /></Tooltip>;
}

export function useRoleActions(guildId: string, full: boolean, copied: (id: string, focusName?: boolean) => void) {
  const [removing, remove] = useState<Role>();
  const [busy, setBusy] = useState(false);
  const guild = useGuild(guildId);
  const active = useRef<string | null>(null);
  useEffect(() => {
    active.current = guildId;
    return () => { active.current = null; };
  }, [guildId]);
  const mounted = () => active.current === guildId;
  async function run(action: () => Promise<void>) {
    if (busy || !mounted()) return;
    setBusy(true);
    try { await action(); }
    catch (e) {
      if (mounted() && !(e instanceof DOMException && e.name === "AbortError")) {
        showToast(e instanceof Error && e.name !== "DiscordAPIError" ? e.message : t("F8FvUy"), { kind: "error" });
      }
    } finally { setBusy(false); }
  }
  const duplicate = (role: Role) => run(async () => {
    const result = await duplicateRole(guildId, role, mounted);
    copied(result.id, true);
    if (!result.positioned || !result.linked) {
      showToast(`${t("kubT4R")}. ${t("iLdiqY")}${result.linked ? "" : ` (${t("5//Muu")})`}`, { kind: "error" });
    }
  });
  const confirm = removing && <ConfirmModal title={t("YWISbQ")} variant="danger" confirmText={t("oyYWHE")} cancelText={t("ETE/oC")}
    onClose={() => remove(undefined)} onConfirm={() => run(async () => {
      if (getRole(guildId, removing.id) !== removing) throw new Error(t("RW4lJz"));
      await deleteRole(guildId, removing.id, mounted);
    })}>
    {tx("9+nrUS", { name: removing.name })}
    {guild?.verification_role_id === removing.id && <Text tag="span" className="guildRoleVerification" color="text-feedback-warning">{t("lXk2SU")}</Text>}
  </ConfirmModal>;
  const create = () => run(async () => {
    const id = await saveRole(guildId, null, { name: t("QBMHvB") }, mounted);
    if (id && mounted()) copied(id);
  });
  const reorder = (order: string[], done: () => void) => run(async () => { await saveRoleOrder(guildId, order); if (mounted()) done(); });
  return { busy, changes: { duplicate, remove, full }, confirm, create, reorder };
}
