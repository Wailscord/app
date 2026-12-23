import { useRef, useState } from "react";
import { Button, Modal, TextArea } from "@/components/common";
import { t } from "@/i18n";
import { canCreateProject } from "@/stores/projectAccess";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { Handoff } from "@/views/conjure/HomeComposer";

const instruction = `Build a profile card (an application profile widget) for my Discord profile.
Read the data from the public source below. It must be reachable without a login.
Recommend which fields the card should show and ask me to confirm or edit them before you build.
`;

export function CustomBoardCard({ close }: { close: () => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [prompt, setPrompt] = useState("");
  const [review, setReview] = useState(false);
  const hide = useStreamerMode(hideInstantInvites);
  const allowed = () => input.current != null && canCreateProject() && hideInstantInvites(useStreamerMode.getState()) === hide;
  return <>
    <Modal title={t("yI85oV")} onClose={close} className="up-customCard" footer={<>
      <Button variant="secondary" onClick={close}>{t("4gTnU0")}</Button>
      <Button disabled={!prompt.trim()} onClick={() => { if (allowed()) setReview(true); }}>{t("CONJURE_COPY_OPEN")}</Button>
    </>}>
      <TextArea textAreaRef={input} label={t("09BSx3")} description={t("SKwzvJ")} placeholder={t("K7zdCZ")} autoFocus rows={5}
        showCharacterCount maxLength={2000} spellCheck={false} autoComplete="off" value={prompt} onChange={next => setPrompt(hide ? redactInvites(next) : next)} />
    </Modal>
    {review && <Handoff action="CONJURE_COPY_OPEN" idea={instruction + "\n" + prompt.trim()} allowed={allowed} showPrompt
      close={() => setReview(false)} onOpened={close} />}
  </>;
}
