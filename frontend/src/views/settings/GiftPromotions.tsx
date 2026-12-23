import { Browser } from "@wailsio/runtime";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Heading, Modal, Spinner, Text, TextInput } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { t, tx, useLocale } from "@/i18n";
import { Markdown, parserFor, RULES } from "@/markdown";
import { isMock, proxied } from "@/platform/native";
import {
  claimGiftPromotion, fetchGiftPromotions, promotionRedemptionURL, promotionTier,
  type GiftPromotion, type GiftPromotionInventory, type PromotionTier,
} from "@/stores/actions/giftPromotions";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { formatDate } from "@/utils/dates";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { useSettingsNavigation } from "./navigation";
import { getEffectiveTheme, subscribeAppearance } from "./prefs";
import { useStreamerMode } from "./streamerMode";
import { Category } from "./ui";
import "./giftPromotions.css";

const parseTerms = parserFor({
  escape: RULES.escape, strong: RULES.strong, em: RULES.em, u: RULES.u, s: RULES.s, br: RULES.br,
  link: RULES.link, autolink: RULES.autolink, url: RULES.url, text: RULES.text,
});

function PromotionCard({ row, eligible, open, light }: {
  row: GiftPromotion; eligible: boolean | null; open(): void; light: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const claimed = row.code != null;
  const description = claimed ? expanded ? "pkxVx6" : "4sFeob" : expanded ? "RBnE+l" : "57+7Qn";
  const logo = proxied(`https://cdn.discordapp.com/promotions/${row.id}/logo-${light ? "light" : "dark"}?size=256`);
  return <div className="giftPromotionCard">
    <div className="giftPromotionMain">
      <div className="giftPromotionLeft">
        <div className="giftPromotionIcon"><img src={logo} alt="" /></div>
        <div>
          <Heading level={3} variant="heading-sm/semibold">{row.title}</Heading>
          <Text variant="body-sm/normal">{tx(description, {
            endDate: formatDate(claimed ? row.redeemUntil : row.claimUntil, "LL"),
            $link: (children, key) => <button key={key} type="button" className="giftPromotionLink" aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>{children}</button>,
          })}</Text>
        </div>
      </div>
      {(claimed || eligible) && <Button size="small" onClick={open}>{claimed ? t("2cHUti") : t("O13yhz")}</Button>}
    </div>
    {expanded && <Text variant="body-xs/normal" className="giftPromotionTerms">
      <Markdown nodes={parseTerms(row.terms, { inline: true, allowLinks: true })}
        onLinkClick={(url, _masked, event) => { if (!url.startsWith("https://")) event.preventDefault(); }} />
    </Text>}
  </div>;
}

function NitroUpsell() {
  const { navigate } = useSettingsNavigation();
  const open = () => navigate("nitro");
  return <div className="giftPromotionUpsell">
    <NitroWheelIcon size="md" color="var(--redesign-button-premium-primary-purple-for-gradient-2)" />
    <Text>{tx("G4fwxK", {
      $link: (children, key) => <button type="button" key={key} className="giftPromotionLink" onClick={open}>{children}</button>,
    })}</Text>
    <Button className="giftPromotionNitro" onClick={open}>{t("mr4K7D")}</Button>
  </div>;
}

function RedemptionCode({ session, code }: { session: PrivatePanelSession; code: string }) {
  const masked = useStreamerMode((s) => s.enabled);
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), 1000);
    return () => window.clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      session.assertCurrent();
      await navigator.clipboard.writeText(code);
      session.assertCurrent();
      setResult("copied");
    } catch { setResult("failed"); }
  }
  return <TextInput value={code} type={masked ? "password" : "text"} readOnly autoComplete="off" spellCheck={false} onClick={(event) => event.currentTarget.select()}
    label={t("s9LFQh")} helperText={t("F+nFTZ")} error={result === "failed" ? t("+XstB0") : undefined}
    trailing={<Button size="small" variant={result === "copied" ? "success" : "brand"} aria-live="polite" onClick={copy}>
      {result === "copied" ? t("t5VZ88") : t("OpuAlK")}
    </Button>} />;
}

function PromotionModal({ row, session, close }: { row: GiftPromotion; session: PrivatePanelSession; close(): void }) {
  const request = useRef<AbortController | null>(null);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  async function redeem() {
    const url = promotionRedemptionURL(row);
    if (!url || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setFailed(false);
    try {
      session.assertCurrent();
      if (!await confirmExternalLink(url, session.account, controller.signal) || controller.signal.aborted) return;
      session.assertCurrent();
      if (Date.now() >= row.redeemUntil) return;
      if (isMock) window.open(url.href, "_blank", "noopener,noreferrer");
      else await Browser.OpenURL(url.href);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOpening(false);
    }
  }
  return <Modal aria-label={row.title} className="giftPromotionModal" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("TulDPl")}</Button>
    <Button submitting={opening} disabled={!promotionRedemptionURL(row)} onClick={redeem}>{t("+zx47d")}</Button>
  </>}>
    <div className="giftPromotionHeader">
      <img src={assetURL("1ab7d1a0b0204a75.svg")} alt="" />
      <Heading variant="heading-xl/semibold">{t("23BfZh")}</Heading>
      <Text>{row.body}</Text>
    </div>
    <div className="settingsDivider" />
    {row.code && <RedemptionCode session={session} code={row.code} />}
    {failed && <Text color="text-feedback-critical" role="alert">{t("+XstB0")}</Text>}
  </Modal>;
}

function ClaimFailure({ close }: { close(): void }) {
  return <Modal onClose={close} aria-label={t("iufib1")} footer={<Button onClick={close}>{t("cpT0Cq")}</Button>}>
    <div className="giftPromotionError">
      <img src={assetURL("26eafe176b5b3454.svg")} alt="" width={141} height={99} />
      <Heading variant="heading-xl/semibold">{t("iufib1")}</Heading>
      <Text>{t("eAn6z2")}</Text>
    </div>
  </Modal>;
}

interface PromotionProps { session: PrivatePanelSession; children?: ReactNode }

function PromotionList({ session, locale, tier, country, children }: PromotionProps & {
  locale: string; tier: PromotionTier; country: string | null;
}) {
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark");
  const [inventory, setInventory] = useState<GiftPromotionInventory>();
  const [dialog, setDialog] = useState<GiftPromotion | "pending" | "failed" | null>(null);
  const claiming = useRef(false);
  useEffect(() => {
    let mounted = true;
    fetchGiftPromotions(session, locale, tier, country).then((result) => {
      if (mounted) setInventory(result);
    }, () => { if (mounted) setInventory(undefined); });
    return () => { mounted = false; };
  }, [session, locale, tier, country]);

  async function open(row: GiftPromotion) {
    if (!inventory || claiming.current) return;
    try {
      session.assertCurrent();
      if (row.code) return setDialog(row);
      claiming.current = true;
      setDialog("pending");
      const code = await claimGiftPromotion(session, inventory, row);
      session.assertCurrent();
      const claimed = { ...row, code };
      setInventory({ ...inventory, rows: inventory.rows.map((item) => item === row ? claimed : item) });
      setDialog((current) => current === "pending" ? claimed : current);
    } catch {
      setDialog((current) => current === "pending" ? "failed" : current);
    } finally { claiming.current = false; }
  }
  if (!inventory?.rows.length) return null;
  const close = () => setDialog(null);
  return <Category id="my-gifts" title={t("YzjdWJ")}>
    <div className={inventory.eligible === false ? "giftPromotions premium" : "giftPromotions"}>
      {inventory.eligible === false && <NitroUpsell />}
      {inventory.rows.map((row) => <PromotionCard key={row.id} row={row} light={theme === "light"}
        eligible={inventory.eligible} open={() => void open(row)} />)}
      {children}
    </div>
    {dialog === "pending" ? <Modal aria-label={t("pfChQr")} onClose={close}><Spinner aria-label={t("pfChQr")} /></Modal>
      : dialog === "failed" ? <ClaimFailure close={close} />
      : dialog && <PromotionModal session={session} row={dialog} close={close} />}
  </Category>;
}

export function GiftPromotions({ session, children }: PromotionProps) {
  const locale = useLocale();
  const user = useCurrentUser();
  const country = useUserStore((state) => state.countryCode);
  if (!user || user.id !== session.account) return null;
  const tier = promotionTier(user);
  return <PromotionList key={`${locale}:${tier}:${country}`} session={session} locale={locale} tier={tier} country={country}>
    {children}
  </PromotionList>;
}
