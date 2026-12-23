import type { ComponentType, ReactNode } from "react";
import { Text } from "@/components/common";
import { BankIcon, CreditCardIcon, PaymentTypeAmericanExpressIcon, PaymentTypeApplePayIcon, PaymentTypeBancontactIcon, PaymentTypeCashAppIcon,
  PaymentTypeDinersClubIcon, PaymentTypeDiscoverIcon, PaymentTypeEpsUberweisungIcon, PaymentTypeGCashIcon, PaymentTypeGiftCardIcon, PaymentTypeGiropayIcon,
  PaymentTypeGoPayIcon, PaymentTypeGrabPayIcon, PaymentTypeIDealWeroIcon, PaymentTypeJcbIcon, PaymentTypeKakaoPayIcon, PaymentTypeMastercardIcon,
  PaymentTypeMoMoWalletIcon, PaymentTypePayPalIcon, PaymentTypePaysafeCardIcon, PaymentTypePixLogoIcon, PaymentTypePrzelewy24Icon, PaymentTypeUnionPayIcon,
  PaymentTypeVenmoIcon, PaymentTypeVisaIcon, type IconProps } from "@/icons";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { formatDate } from "@/utils/dates";
import { timestampFromId } from "@/utils/snowflake";
import type { PaymentSource } from "./data";
import "./billing.css";

const names: Readonly<Record<number, MessageKey>> = {
  2: "2dgEq+", 3: "y+0MQZ", 4: "edKX/1", 5: "u25uL0", 7: "boznHN", 8: "PjehcF", 9: "T5davE", 10: "J0A1Vk", 11: "jYOezc", 12: "43J8JK",
  13: "CSVexi", 14: "1ITkfq", 16: "nSbwqC", 17: "+rbTmL", 18: "RFi12i", 19: "/FQWfA", 20: "JG3WQU", 21: "JkKNss",
};
const icons: Readonly<Record<number, ComponentType<IconProps>>> = {
  2: PaymentTypePayPalIcon, 3: PaymentTypeGiropayIcon, 5: PaymentTypePrzelewy24Icon, 7: PaymentTypePaysafeCardIcon, 8: PaymentTypeGCashIcon,
  9: PaymentTypeGrabPayIcon, 10: PaymentTypeMoMoWalletIcon, 11: PaymentTypeVenmoIcon, 12: PaymentTypeGoPayIcon, 13: PaymentTypeKakaoPayIcon,
  14: PaymentTypeBancontactIcon, 15: PaymentTypeEpsUberweisungIcon, 16: PaymentTypeIDealWeroIcon, 17: PaymentTypeCashAppIcon,
  18: PaymentTypeApplePayIcon, 19: PaymentTypeGiftCardIcon, 20: PaymentTypePixLogoIcon, 21: PaymentTypePixLogoIcon,
};
const cardIcons: Readonly<Record<string, ComponentType<IconProps>>> = {
  visa: PaymentTypeVisaIcon, mastercard: PaymentTypeMastercardIcon, amex: PaymentTypeAmericanExpressIcon, discover: PaymentTypeDiscoverIcon,
  diners: PaymentTypeDinersClubIcon, jcb: PaymentTypeJcbIcon, unionpay: PaymentTypeUnionPayIcon,
};
const idealBanks: Readonly<Record<string, string>> = {
  abn_amro: "ABN AMRO", asn_bank: "ASN Bank", bunq: "Bunq", "ing ": "ING", knab: "Knab", n26: "N26", nn: "Nationale-Nederlanden", rabobank: "Rabobank",
  revolut: "Revolut", regiobank: "RegioBank", sns_bank: "SNS Bank (De Volksbank)", triodos_bank: "Triodos Bank", van_lanschot: "Van Lanschot",
  yoursafe: "Yoursafe", handelsbanken: "Handelsbanken",
};
const epsBanks: Readonly<Record<string, string>> = {
  arzte_und_apotheker_bank: "Ärzte- und Apothekerbank", austrian_anadi_bank_ag: "Austrian Anadi Bank AG", bank_austria: "Bank Austria",
  bankhaus_carl_spangler: "Bankhaus Carl Spängler & Co.AG", bankhaus_schelhammer_und_schattera_ag: "Bankhaus Schelhammer & Schattera AG",
  bawag_psk_ag: "BAWAG P.S.K. AG", bks_bank_ag: "BKS Bank AG", brull_kallmus_bank_ag: "Brüll Kallmus Bank AG", btv_vier_lander_bank: "BTV VIER LÄNDER BANK",
  capital_bank_grawe_gruppe_ag: "Capital Bank Grawe Gruppe AG", dolomitenbank: "Dolomitenbank", easybank_ag: "Easybank AG",
  erste_bank_und_sparkassen: "Erste Bank und Sparkassen", hypo_alpeadriabank_international_ag: "Hypo Alpe-Adria-Bank International AG",
  hypo_noe_lb_fur_niederosterreich_u_wien: "HYPO NOE LB für Niederösterreich u. Wien", hypo_oberosterreich_salzburg_steiermark: "HYPO Oberösterreich, Salzburg, Steiermark",
  hypo_tirol_bank_ag: "Hypo Tirol Bank AG", hypo_vorarlberg_bank_ag: "Hypo Vorarlberg Bank AG", hypo_bank_burgenland_aktiengesellschaft: "HYPO-BANK BURGENLAND Aktiengesellschaft",
  marchfelder_bank: "Marchfelder Bank", oberbank_ag: "Oberbank AG", raiffeisen_bankengruppe_osterreich: "Raiffeisen Bankengruppe Österreich",
  schoellerbank_ag: "Schoellerbank AG", sparda_bank_wien: "Sparda-Bank Wien", volksbank_gruppe: "Volksbank Gruppe", volkskreditbank_ag: "Volkskreditbank AG",
  vr_bank_braunau: "VR-Bank Braunau",
};

const bold = { $b: (children: ReactNode) => <b>{children}</b> };
const capitalize = (text = "") => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const linkedBankAccount = (source: PaymentSource) => source.type === 1 && source.brand === "link" && source.last_4 === "0000";

export function paymentSourceLabel(source: PaymentSource): ReactNode {
  if (linkedBankAccount(source)) return tx("ixNwPL", { ...bold, date: formatDate(timestampFromId(source.id), "LL") });
  if (source.type === 1) return tx("o/dsrL", { brand: capitalize(source.brand), last_4: source.last_4 ?? "" });
  if (source.type === 15) return tx("hSPoZw", { ...bold, bank: epsBanks[source.bank ?? ""] ?? t("jdPblk") });
  if (source.type === 16 && source.bank) return tx("9kUlRU", { ...bold, bank: idealBanks[source.bank] ?? t("jdPblk") });
  return t(names[source.type] ?? "jdPblk");
}

export function paymentSourceDetail(source: PaymentSource): string | undefined {
  switch (source.type) {
    case 1: {
      if (linkedBankAccount(source) || !source.expires_month || !source.expires_year) return;
      const month = new Date(2000, source.expires_month - 1).toLocaleString(getLocale(), { month: "short" });
      return t("8rTTuf", { month, year: source.expires_year });
    }
    case 2: case 4: case 5: return source.email;
    case 11: return source.username && `@${source.username}`;
    case 17: return source.username;
  }
}

export function PaymentSourceIcon({ source, size = "lg" }: { source: PaymentSource; size?: IconProps["size"] }) {
  const Icon = linkedBankAccount(source) ? BankIcon : source.type === 1 ? cardIcons[source.brand?.toLowerCase() ?? ""] : icons[source.type];
  const Shown = Icon ?? CreditCardIcon;
  return <Shown size={size} aria-hidden />;
}

export function PaymentSourceSummary({ source, isDefault = false, isForSubscription = false, showSubtext = false, showLabels = false, showIcon = true, balance }: {
  source: PaymentSource; isDefault?: boolean; isForSubscription?: boolean; showSubtext?: boolean; showLabels?: boolean; showIcon?: boolean;
  balance?: string;
}) {
  const detail = showSubtext && paymentSourceDetail(source);
  const label = (key: MessageKey, tone?: "critical") => <Text tag="span" variant="body-xs/semibold" color="none" className="paymentSourceTag" data-tone={tone}>{t(key)}</Text>;
  return <div className="paymentSourceSummary">
    {showIcon && <PaymentSourceIcon source={source} />}
    <div>
      <div className="paymentSourceTitle">
        <Text tag="span" variant="body-md/semibold" color="text-strong">{balance && source.type === 19 ? t("Jz6+Oj", { amount: balance }) : paymentSourceLabel(source)}</Text>
        {showLabels && isDefault && label("bBvAEH")}
        {isForSubscription && label("YCrcPL")}
        {showLabels && source.invalid && label("851k93", "critical")}
      </div>
      {detail && <Text variant="body-sm/normal" color="text-subtle">{detail}</Text>}
    </div>
  </div>;
}
