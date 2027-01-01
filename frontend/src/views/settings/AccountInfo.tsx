import { useState } from "react";
import { TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { maskContact } from "@/stores/actions/account";
import type { AccountCredentialAction } from "@/stores/accountCredentials";
export type { AccountCredentialAction } from "@/stores/accountCredentials";
import { userTag } from "@/utils";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { AccountAgeGroup } from "./AccountAgeGroup";
import { ResendVerification } from "./ResendVerification";
import { ButtonSetting, Category } from "./ui";

function ContactValue({ field, value }: { field: "email" | "phone"; value: string }) {
  const [visible, setVisible] = useState(false);
  const label = field === "email" ? visible ? "nqTD4d" : "Zvx+yV" : visible ? "jllbv+" : "eY3xlT";
  return <span className="accountContact">
    <span>{visible ? value : maskContact(field, value)}</span>
    <TextButton aria-label={t(label)} onClick={() => setVisible(!visible)}>{t(visible ? "fgq1gs" : "dcztdU")}</TextButton>
  </span>;
}

export function AccountInfo({ user, edit }: { user: CurrentUser; edit(action: AccountCredentialAction): void }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const claimed = hidden || user.email != null || user.phone != null;
  return <Category title={t("apNo4l")} id="account-info">
    {!hidden && user.email && !user.verified && <InlineNotice type="warning" title={t("tuGzBT")}
      trailing={<ResendVerification key={user.email} userId={user.id} email={user.email} compact />}>{t("NAzplE")}</InlineNotice>}
    {!claimed && <InlineNotice type="critical" title={t("/3qnL/")} action={{ text: t("7psymi"), onClick: () => edit("claim") }}>{t("qKs3vg")}</InlineNotice>}
    <ButtonSetting title={t("qqhR3L")} subtitle={claimed ? undefined : t("7Ngnyr")} trailingText={hidden ? t("FDIKss") : userTag(user)}
      label={t("bt75uw")} aria-label={t("JECa91")} disabled={!claimed} onClick={() => edit("username")} />
    {claimed ? (["email", "phone"] as const).map((field) => {
      const email = field === "email";
      const value = hidden ? null : user[field];
      const add = !hidden && !value;
      const label = email ? t(add ? "pvBD+W" : "8peUT0") : t(add ? "SfUuE+" : "YDabSe");
      return <ButtonSetting key={field} title={t(email ? "tlZllC" : "kerONq")} label={t(add ? "OYkgVk" : "bt75uw")}
        aria-label={label} onClick={() => edit(field)} trailingText={hidden ? t("FDIKss") : value
          ? <ContactValue key={value} field={field} value={value} /> : t(email ? "8SfTN/" : "I5kDqj")} />;
    }) : <ButtonSetting title={t("tlZllC")} trailingText={t("qxk9zo")} label={t("BleMPB")} onClick={() => edit("claim")} />}
    <AccountAgeGroup section="account-info" />
  </Category>;
}
