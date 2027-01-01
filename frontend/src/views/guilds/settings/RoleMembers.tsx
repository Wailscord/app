import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, ConfirmModal, Modal, Popout, SearchBar, Text, openContextMenu, Avatar, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleXIcon, GroupIcon } from "@/icons";
import { MAX_ROLE_ADDITIONS, addRoleMembers, changeRoleMember, loadRoleMembers } from "@/stores/actions/roleMembers";
import { getMember } from "@/stores/member";
import { useRolePreview } from "@/stores/rolePreview";
import { getUser } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { PersonLabel, RoleMemberList, useRolePeople, type RolePerson } from "./RoleMemberList";
import { TagSearch } from "./TagSearch";

interface Props {
  guildId: string;
  role: Role;
  locked: boolean;
  count?: number;
}

function useMounted() {
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  return active;
}

function AddMembers({ guildId, role, close }: Pick<Props, "guildId" | "role"> & { close: () => void }) {
  const active = useMounted();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { rows } = useRolePeople(guildId, role.id, query, true);
  const full = selected.length >= MAX_ROLE_ADDITIONS;
  const toggle = (id: string) => {
    setError(false);
    setSelected((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : ids.length >= MAX_ROLE_ADDITIONS ? ids : [...ids, id]);
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const failed = await addRoleMembers(guildId, role, selected, () => active.current);
      if (!failed.length) return close();
      setSelected(failed);
      setError(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  };
  const stale = selected.some((id) => getMember(guildId, id)?.roles.includes(role.id) !== false);
  return <Modal title={t("ZYOK46")} className="guildRoleAdd" dismissable={!busy} onClose={close}
    subtitle={tx("qP+nuZ", { numMembers: MAX_ROLE_ADDITIONS, roleName: role.name })}
    footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button submitting={busy} disabled={stale || !selected.length} onClick={() => void submit()}>{t("OYkgVk")}</Button>
    </>}>
    <TagSearch tags={selected.map((id) => {
      const user = getUser(id), member = getMember(guildId, id);
      return { id, name: displayName(user, member) || id, icon: user && <Avatar size={16} src={displayAvatarURL(user, member, guildId, false, 16)} aria-hidden /> };
    })} query={query} onQuery={setQuery} placeholder={t("vMiCaQ")} disabled={busy} onRemove={toggle} />
    {(error || stale) && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t(stale ? "RW4lJz" : "iLdiqY")}</Text>}
    <Text variant="body-sm/medium" className="guildRoleAddTitle">{t("9Oq93m")}</Text>
    <RoleMemberList key={query} rows={rows} empty={<Text variant="body-sm/normal" color="text-muted">{t("FVJt+8")}</Text>}>
      {(person) => {
        const id = person.user.id, checked = selected.includes(id);
        const disabled = busy || (!checked && full);
        return <button type="button" role="checkbox" className="guildRoleChoice wc-focus-ring" aria-checked={checked} disabled={disabled} onClick={() => { toggle(id); setQuery(""); }}>
          <PersonLabel person={person} /><Checkbox checked={checked} disabled={disabled} displayOnly />
        </button>;
      }}
    </RoleMemberList>
  </Modal>;
}

export function RoleMembers({ guildId, role, locked, count }: Props) {
  const active = useMounted();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<Role>();
  const [removing, setRemoving] = useState<{ person: RolePerson; role: Role }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const { rows, people } = useRolePeople(guildId, role.id, query);
  const preview = useRolePreview(guildId);
  const disabled = locked || role.managed || !!preview;
  useEffect(() => {
    let mounted = true;
    void loadRoleMembers(guildId, role.id, () => mounted).catch(() => { if (mounted) setIncomplete(true); });
    return () => { mounted = false; };
  }, [guildId, role.id]);
  const remove = async (person: RolePerson, reviewed: Role) => {
    if (busy || disabled) return;
    setError(false);
    setBusy(true);
    try { await changeRoleMember(guildId, reviewed, person.user.id, false, () => active.current); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  const add = () => setAdding(role);
  const empty = <div className="guildRolePerson guildRoleEmpty"><GroupIcon size="md" />
    <Text variant="body-sm/semibold" color="text-muted">{tx("P9pZOW", { addMembersHook: (label, key) => disabled ? null :
      <button key={key} className="wc-focus-ring" disabled={busy} onClick={add}>{label}</button> })}</Text>
  </div>;
  return <>
    <div className="guildRolePersonSearch">
      <SearchBar query={query} onChange={setQuery} placeholder={t("pYHobK")} />
      <Button size="small" onClick={add} disabled={disabled || busy} title={disabled ? t("wkrQaK") : undefined}>{t("cHszXg")}</Button>
    </div>
    {(incomplete || (count != null && count > people.length)) && <InlineNotice>{t("RQxHZ8")}</InlineNotice>}
    {error && <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{t("iLdiqY")}</Text>}
    <RoleMemberList key={query} rows={rows} empty={empty}>{(person) => <>
      <Popout position="left" renderPopout={({ closePopout }) => <UserPopout userId={person.user.id} guildId={guildId} onClose={closePopout} />}>
        <button type="button" className="guildRoleProfile wc-focus-ring" onContextMenu={(e) => openContextMenu(e, (close) =>
          <UserContextMenu user={person.user} guildId={guildId} onClose={close} />)}><PersonLabel person={person} /></button>
      </Popout>
      <Tooltip text={t(disabled ? "wkrQaK" : "7sFNfW")} labelChild={false}><button type="button" className="guildRoleRemove wc-focus-ring" aria-label={`${t("7sFNfW")} ${person.name}`}
        disabled={disabled || busy} onClick={(event) => event.shiftKey ? void remove(person, role) : setRemoving({ person, role })}>
        <CircleXIcon size="xs" />
      </button></Tooltip>
    </>}</RoleMemberList>
    {adding && !disabled && <AddMembers guildId={guildId} role={adding} close={() => setAdding(undefined)} />}
    {removing && !disabled && <ConfirmModal title={t("7sFNfW")} cancelText={t("ETE/oC")} confirmText={t("N86XcP")} variant="danger"
      onClose={() => setRemoving(undefined)} onConfirm={() => remove(removing.person, removing.role)}>
      {tx("scORUv", { username: removing.person.name, roleName: removing.role.name })}
      <Text tag="span" className="guildRoleLocked" variant="body-sm/normal" color="text-muted">{t("jxIxJL")}</Text>
    </ConfirmModal>}
  </>;
}
