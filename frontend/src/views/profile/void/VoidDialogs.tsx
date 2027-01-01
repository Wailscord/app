import { useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, type MessageKey } from "@/i18n";
import { navigate } from "@/router";

const pages: readonly { title: MessageKey; text: readonly MessageKey[]; button: MessageKey }[] = [
  { title: "lQTMTN", text: ["7WBlDR", "nTk7yd"], button: "0HeB+i" },
  { title: "unG+Ki", text: ["N3LCvc", "7pN4MZ"], button: "eGxDpc" },
  { title: "xD/Zvs", text: ["w7R0o+"], button: "WyljTh" },
  { title: "X3fJHg", text: ["OHGz/d", "Ch8oI5"], button: "FHMsJh" },
  { title: "+aS1XU", text: ["8PN7Jp"], button: "wsnhK/" },
];
const guard = 350;

export function VoidTerms({ accept, close }: { accept(): void; close(): void }) {
  const [index, setIndex] = useState(0);
  const body = useRef<HTMLDivElement>(null), ready = useRef(0);
  const page = pages[index];
  useLayoutEffect(() => {
    if (!index) return;
    const heading = body.current?.closest("[role=dialog]")?.querySelector<HTMLElement>(".modalHeaderTitle");
    if (heading) { heading.tabIndex = -1; heading.focus(); }
  }, [index]);
  function next() {
    if (performance.now() < ready.current) return;
    ready.current = performance.now() + guard;
    if (index < pages.length - 1) { setIndex(index + 1); return; }
    accept();
    close();
  }
  return <Modal title={t(page.title)} onClosing={() => performance.now() < ready.current ? false : undefined} onClose={close}
    footer={<Button onClick={next} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }}>{t(page.button)}</Button>}>
    <div ref={body} className="voidTerms">{page.text.map((key) => <Text key={key} tag="p" variant="body-md/normal">{t(key)}</Text>)}</div>
  </Modal>;
}

const tripled = "https://cdn.discordapp.com/assets/content/a5e059af7c16750f382df02ee50c55be2ee90575e42ff1790aa2067c7c890a16.riv";

export function OutOfOrbs({ close, leave }: { close(): void; leave(): void }) {
  const reducedMotion = useReducedMotion();
  return <IllustratedModal title={t("hasoQT")} subtitle={t("VuuFZt")} onClose={close}
    graphic={<RiveArtwork decorative className="voidOrbs" src={tripled} artboard="Torbs_Multiply" stateMachine="SM_Torbs_Multiply" reducedMotion={reducedMotion} />}
    footer={<>
      <Button variant="secondary" onClick={() => { close(); leave(); navigate("/quest-home"); }}>{t("PYOIyK")}</Button>
      <Button onClick={close}>{t("NhQXzj")}</Button>
    </>} />;
}
