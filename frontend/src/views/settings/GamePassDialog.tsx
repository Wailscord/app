import { Browser } from "@wailsio/runtime";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, ConfirmModal, Heading, Modal, Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { CircleInformationIcon, CloudIcon, GiftIcon, ScreenStreamIcon, ServerGridIcon } from "@/icons";
import { isMock, proxied } from "@/platform/native";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { claimPartnerPass, loadPartnerPass, passStatus, removePartnerPass, usePartnerPass } from "@/stores/partnerPass";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { openModal } from "@/views/menus/shared";
import "./gamePassDialog.css";

const logo = "https://cdn.discordapp.com/assets/content/7ade8acce1774614eee4dbeb37b20b44fe7cb2a2b70b5107413ed7ee724e1344.png";
const art = "https://cdn.discordapp.com/assets/content/b565e9fbc877550c994314613b3d30af48001372642b027b45bd577f71a86442.png";
const perks = [[ServerGridIcon, "bpksos"], [CloudIcon, "5rbQbD"], [GiftIcon, "b1X5Jf", "AyECej"], [ScreenStreamIcon, "xZiyZj"]] as const;
const actions = {
  open: { label: "EL3rU4", hint: undefined },
  claiming: { label: "EL3rU4", hint: "Fs74z9" },
  claimed: { label: "Z2Ipu/", hint: "hjlZZf" },
  removing: { label: "wBz9aO", hint: "hjlZZf" },
} as const;

async function claim(session: PrivatePanelSession) {
  const target = URL.parse(await claimPartnerPass(session) ?? "");
  if (!target || !await confirmExternalLink(target, session.account)) return;
  session.assertCurrent();
  if (isMock) window.open(target.href, "_blank", "noopener,noreferrer");
  else await Browser.OpenURL(target.href);
}

function PassAction({ session }: { session: PrivatePanelSession }) {
  const { state, known, busy } = usePartnerPass();
  const status = passStatus(state), { label, hint } = actions[status];
  const leaving = status === "claimed" || status === "removing";
  function act() {
    if (!leaving) return void claim(session).catch(() => {});
    openModal((close) => <ConfirmModal title={t("/GObQk")} subtitle={t("r/jeXi")} confirmText={t("bVwQhX")} cancelText={t("ETE/oC")} variant="danger"
      onConfirm={() => removePartnerPass(session)} onClose={close} />);
  }
  return <>
    <Button fullWidth variant={leaving ? "critical-secondary" : "brand"} disabled={status === "removing"} submitting={busy || !known} onClick={act}>{t(label)}</Button>
    {known && hint && <div className="gamePassHint"><CircleInformationIcon size="xs" color="var(--text-subtle)" />
      <Text variant="body-xs/medium" color="text-subtle">{t(hint)}</Text></div>}
  </>;
}

export function GamePassDialog({ close }: { close(): void }) {
  const mounted = useRef(true);
  const [session] = useState(() => privatePanelSession(() => mounted.current));
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { void loadPartnerPass(session).catch(close); }, [session]);
  return <Modal aria-label={t("ukvxpp")} size="dynamic" className="gamePassDialog" onClose={close}>
    <div className="gamePassOffer">
      <img src={proxied(logo)} alt="Xbox Game Pass" width={160} height={20} />
      <div>
        <Heading variant="heading-xl/semibold" color="text-strong">{t("ukvxpp")}</Heading>
        <Text className="gamePassTerms" variant="body-sm/medium" color="text-subtle">{tx("FO4faL", { termsLink: "https://support.discord.com/hc/articles/39188406147479",
          $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
        <PassAction session={session} />
      </div>
    </div>
    <div className="gamePassPerks">
      <img src={proxied(art)} alt="" />
      <ul>{perks.map(([Icon, text, tooltip]) => <li key={text}><Icon size="sm" color="var(--icon-strong)" /><Text variant="body-md/medium">{t(text)}</Text>
        {tooltip && <Tooltip text={t(tooltip)}><span className="gamePassNote"><CircleInformationIcon size="xxs" color="var(--icon-default)" /></span></Tooltip>}</li>)}</ul>
    </div>
  </Modal>;
}
