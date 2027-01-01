import { useMemo, useState } from "react";
import { Avatar, Button, Checkbox, Modal, OverflowCount, Popout, Scroller, SearchBar, TabBar, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { useGuild, useMember, useMemberStore, useSortedRoles, useUser } from "@/stores";
import { changeMemberRoles, MAX_BULK_ROLES } from "@/stores/actions/bulkModeration";
import { useAccess } from "@/stores/channelAccess";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getUser } from "@/stores/user";
import { displayAvatarURL, displayName } from "@/utils";
import { Permissions } from "@/utils/permissions";
import { moderationRights } from "@/views/profile/perms";
import { InlineNotice } from "@/views/settings/ui";
import { refreshed } from "@/stores/copyRefresh";
import { reportBulk } from "./BulkDialogs";
import { RoleDot } from "./MemberName";

const SHOWN = 3;
const SENSITIVE = [Permissions.KICK_MEMBERS, Permissions.BAN_MEMBERS, Permissions.ADMINISTRATOR, Permissions.MANAGE_CHANNELS, Permissions.MANAGE_GUILD,
  Permissions.MANAGE_ROLES, Permissions.MANAGE_MESSAGES, Permissions.MANAGE_WEBHOOKS, Permissions.MANAGE_EVENTS, Permissions.MANAGE_THREADS,
  Permissions.MODERATE_MEMBERS, Permissions.MANAGE_OFFICIAL_MESSAGES].reduce((all, one) => all | one, 0n);

interface Props { guildId: string; ids: string[]; close(): void }
type Action = "add" | "remove";

function SelectedFace({ guildId, id }: { guildId: string; id: string }) {
  const user = useUser(id), member = useMember(guildId, id);
  return user && <Avatar size={20} src={displayAvatarURL(user, member, guildId, false, 40)} />;
}

function SelectedRow({ guildId, id }: { guildId: string; id: string }) {
  const user = useUser(id), member = useMember(guildId, id);
  return user && <li><Avatar size={24} src={displayAvatarURL(user, member, guildId, false, 48)} /><Text tag="span" variant="body-sm/medium" lineClamp={1}>{displayName(user, member)}</Text></li>;
}

function SelectedMembers({ guildId, ids }: Omit<Props, "close">) {
  useMemberStore((state) => state.members.get(guildId));
  const names = ids.slice(0, SHOWN).map((id) => {
    const user = getUser(id);
    return user ? displayName(user, getMember(guildId, id)) : id;
  });
  const [first, second, third] = names, extra = ids.length > SHOWN;
  const list = (close: () => void) => <Scroller className="bulkRoleUsers"><ul aria-label={t("t6QKaP")} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
    {ids.map((id) => <SelectedRow key={id} guildId={guildId} id={id} />)}
  </ul></Scroller>;
  return <div className="bulkRoleMembers">
    <div className="bulkRoleFaces" role="group" aria-label={t("t6QKaP")}>
      {ids.slice(0, extra ? SHOWN - 1 : SHOWN).map((id) => <SelectedFace key={id} guildId={guildId} id={id} />)}
      {extra && <Text tag="span" variant="body-xs/semibold" color="interactive-text-default" className="bulkRoleCount"><OverflowCount count={ids.length - SHOWN + 1} /></Text>}
    </div>
    <Text variant="body-sm/normal" color="text-subtle" lineClamp={1} className="bulkRoleNames">
      <span className="hiddenVisually">{t("sqCqvs")} </span>
      {extra ? tx("Xj4dhN", { first, second, count: ids.length - 2, onOpen: "", $link: (children, key) => <Popout key={key} renderPopout={({ closePopout }) => list(closePopout)}>
        <button type="button" className="bulkRoleMore wc-focus-ring">{children}</button>
      </Popout> }) : ids.length === 1 ? t("J+Wpst", { first }) : ids.length === 2 ? t("gwRP0Y", { first, second }) : t("QDB5et", { first, second, third })}
    </Text>
  </div>;
}

function useEditableRoles(guildId: string) {
  const roles = useSortedRoles(guildId), guild = useGuild(guildId);
  const manager = useAccess(() => can(Permissions.MANAGE_GUILD, guild));
  const rights = moderationRights(guildId, "");
  return roles.filter((role) => role.id !== guildId && !role.managed && (rights?.isOwner || role.position < (rights?.myTopRole ?? 0)) &&
    (manager || !(BigInt(role.permissions) & SENSITIVE)));
}

export function BulkRolesModal({ guildId, ids, close }: Props) {
  const [action, setAction] = useState<Action>("add");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Record<Action, string[]>>({ add: [], remove: [] });
  const editable = useEditableRoles(guildId), members = useMemberStore((state) => state.members.get(guildId)), version = useMemberStore((state) => state.v);
  const held = useMemo(() => {
    void version;
    const counts = new Map<string, number>();
    for (const id of ids) for (const role of members?.get(id)?.roles ?? []) counts.set(role, (counts.get(role) ?? 0) + 1);
    return counts;
  }, [ids, members, version]);
  const roles = action === "add" ? editable : editable.filter((role) => held.has(role.id));
  const shown = roles.filter((role) => role.name.toLowerCase().includes(query.toLowerCase()));
  const picked = roles.filter((role) => chosen[action].includes(role.id)), full = picked.length >= MAX_BULK_ROLES;
  const toggle = (id: string, on: boolean) => setChosen({ ...chosen, [action]: on ? [...chosen[action], id] : chosen[action].filter((role) => role !== id) });
  function submit() {
    showToast(t("JZ0+/0"));
    void reportBulk(changeMemberRoles(guildId, ids, picked.map((role) => role.id), action), { success: "MWvxdK", partial: "XGfY0Z", failed: "aYi2eS" });
    close();
  }
  return <Modal title={t("maeAjm", { count: ids.length })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant={action === "add" ? "brand" : "danger"} disabled={!picked.length} onClick={submit}>{t(action === "add" ? "nHzh/X" : "K3ZhuJ", { count: picked.length })}</Button>
  </>}>
    <div className="bulkRoles">
      {full && <InlineNotice role="status">{t("ydcz2f", { max: MAX_BULK_ROLES })}</InlineNotice>}
      <SelectedMembers guildId={guildId} ids={ids} />
      <div><TabBar className="bulkRoleTabs" aria-label={t("HLUgs8")} selected={action} onSelect={(id) => setAction(id === "remove" ? "remove" : "add")}
        items={[{ id: "add", label: t("OYkgVk") }, { id: "remove", label: t("N86XcP") }]} />
        {roles.length ? <SearchBar size="md" autoFocus query={query} onChange={setQuery} placeholder={t("Sojqsr")} /> : <Text color="text-subtle">{t(action === "add" ? "v65TBm" : "2U13qa")}</Text>}
      </div>
      {roles.length > 0 && (shown.length ? <Scroller className="bulkRoleList"><div role="group" aria-label={t(action === "add" ? "/LCz1j" : "xdpeXG")}>
        {shown.map((role) => <Checkbox key={role.id} checked={chosen[action].includes(role.id)} disabled={full && !chosen[action].includes(role.id)} onChange={(on) => toggle(role.id, on)}>
          <span className="bulkRoleLabel"><RoleDot role={role} guildId={guildId} /><span>{action === "add" ? role.name : tx("0Cbkgq", { roleName: role.name, held: held.get(role.id) ?? 0, total: ids.length,
            countHook: (children, key) => <Text key={key} tag="span" color="text-subtle" aria-hidden>{children}</Text>,
            accessibleCountHook: (children, key) => <span key={key} className="hiddenVisually">{children}</span> })}</span></span>
        </Checkbox>)}
      </div></Scroller> : <Text>{t(refreshed("Xe+fJM", "lY16sT"))}</Text>)}
    </div>
  </Modal>;
}
