import { useRef, useState } from "react";
import { Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CirclePlusIcon, PencilIcon, TrashIcon } from "@/icons";
import { updateUserSettings } from "@/stores/actions";
import { randomStatusPrompt, type StatusPrompt } from "@/stores/customStatus";
import { getStatus } from "@/stores/presence";
import { customStatusEmoji, getCustomStatus, useUserSetting } from "@/stores/userSettings";
import { showStatusError } from "@/views/guilds/AccountStatus";
import { CustomStatusModal } from "@/views/guilds/CustomStatus";
import { openPeopleModal } from "./modalHost";
import { StatusBubble } from "./StatusBubble";

export function editCustomStatus(userId: string, prompt?: StatusPrompt) {
  openPeopleModal((close) => <CustomStatusModal userId={userId} status={getStatus(userId)} prompt={prompt} onClose={close} />);
}

export function OwnStatus({ edit }: { edit(prompt?: StatusPrompt): void }) {
  const custom = useUserSetting(getCustomStatus);
  const [prompt] = useState(randomStatusPrompt);
  const [visible, setVisible] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!custom) {
    const content = <span className="up-statusContent"><CirclePlusIcon size="xs" color="currentColor" />
      <Text tag="span" variant="body-sm/normal" color="none" className="up-statusPrompt">{t(prompt)}</Text></span>;
    return <>
      <div className="up-statusReference" aria-hidden><div className="up-statusOuter"><div className="up-statusInner">{content}</div></div></div>
      <div className="up-statusBubble is-editable"><div className="up-statusOuter">
        <button ref={button} type="button" className="up-statusInner up-statusAdd wc-focus-ring" aria-label={t("zrpF/b")}
          aria-description={`${t("EVV6uZ")}: ${t(prompt)}`} onClick={() => edit(prompt)}>{content}</button>
      </div></div>
    </>;
  }
  function clear() {
    updateUserSettings({ status: { customStatus: null } }).then(() => requestAnimationFrame(() => button.current?.focus()), showStatusError);
  }
  return <StatusBubble editable label={t("SlKMnR")} emoji={customStatusEmoji(custom)} text={custom.text} onVisible={setVisible} toolbar={(expandable) =>
    <div className="up-statusTools is-own" data-visible={visible}>
      <Tooltip text={t("bt75uw")} delay={expandable ? 300 : 0} labelChild={false}><button ref={button} type="button" className="wc-focus-ring" onClick={() => edit()} aria-label={t("QdHxos")} aria-haspopup="dialog"><PencilIcon size="xs" color="currentColor" /></button></Tooltip>
      <Tooltip text={t("VkKicb")} delay={expandable ? 300 : 0} labelChild={false}><button type="button" className="wc-focus-ring" onClick={clear} aria-label={t("wfYTHe")}><TrashIcon size="xs" color="currentColor" /></button></Tooltip>
    </div>} />;
}
