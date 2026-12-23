import { Button, ConfirmModal, Modal, Text } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { Channel, Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { navigate } from "@/router";
import { getChannelDeletion, leaveGuild } from "@/stores/actions/channels";
import { getGuild, isJoinedGuild, isUnavailable } from "@/stores/guild";
import { getRolePreview } from "@/stores/rolePreview";
import { useUserStore } from "@/stores/user";
import { DeleteChannelModal } from "@/views/guilds/DeleteChannelModal";
import { CreateChannelModal } from "@/views/guilds/CreateChannelModal";
import { ServerPermissions } from "@/views/settings/MessagingPermissions";
import { openModal } from "./shared";
import "./modals.css";

function reportError(error: unknown) {
  console.error("[menus] request failed", error);
  showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
}

export function openLeaveGuildModal(guild: Guild, assertCurrent?: () => void, onLeaving?: (leaving: boolean) => void): void {
  const { currentUserId, authSession } = useUserStore.getState();
  const hub = guild.features.includes("HUB");
  function check() {
    assertCurrent?.();
    const current = getGuild(guild.id);
    if (!authSession || useUserStore.getState().authSession !== authSession || !current || current.name !== guild.name ||
        current.owner_id === currentUserId || !isJoinedGuild(guild.id) || isUnavailable(guild.id) || getRolePreview(guild.id)) {
      throw new DOMException("Cannot leave this server", "AbortError");
    }
  }
  openModal((close) => (
    <ConfirmModal
      title={t("1GX6P/", { name: guild.name })}
      confirmText={t(hub ? "Dv8gFT" : "J2TBi3")}
      cancelText={t("4gTnU0")}
      variant="danger"
      onClose={close}
      onConfirm={async () => {
        onLeaving?.(true);
        try {
          await leaveGuild(guild.id, false, check);
          announce(t("7iPyVW"));
          if (useUserStore.getState().authSession === authSession) navigate("/channels/@me");
        } catch (error) {
          onLeaving?.(false);
          if (!(error instanceof DOMException && error.name === "AbortError")) reportError(error);
        }
      }}
    >
      <Text variant="body-md/normal">{tx(hub ? "ZHTXVD" : "ZEXC0r", { name: guild.name })}</Text>
    </ConfirmModal>
  ));
}

export function confirmPostReplacement(): Promise<boolean> {
  return new Promise((resolve) => {
    openModal((close) => <Modal size="small" title={t("IMbjxo")} subtitle={t("mi5+Vl")}
      onClosing={() => resolve(false)} onClose={close}
      footer={<Button autoFocus onClick={() => { resolve(true); close(); }}>{t("BddRzS")}</Button>} />);
  });
}

export function openDeleteChannelModal(channel: Channel, leaveSettings?: () => void): void {
  if (!getChannelDeletion(channel.id)) return;
  openModal(close => <DeleteChannelModal channel={channel} close={close} leaveSettings={leaveSettings} />);
}

export function openCreateChannelModal(guild: Guild, category = false, parentId?: string | null, cloneChannelId?: string, kind?: "voice" | "forum"): void {
  openModal((close) => <CreateChannelModal guildId={guild.id} category={category} parentId={parentId} cloneChannelId={cloneChannelId} kind={kind} onClose={close} />);
}

export function openPrivacyModal(guild: Guild): void {
  openModal((close) => <Modal title={t("BayiAo")} subtitle={guild.name} onClose={close} size="small"
    footer={<Button onClick={close}>{t("i4jeWR")}</Button>}>
    <div className="settingsStack">
      <ServerPermissions guildId={guild.id} />
      <Text variant="body-sm/normal">{tx("LNsV04", { policyLink: "https://discord.com/safety/360043709612-our-policies" })}</Text>
    </div>
  </Modal>);
}
