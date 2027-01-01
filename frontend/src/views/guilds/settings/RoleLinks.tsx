import { Fragment, useEffect, useState } from "react";
import { Button, Spinner, Text, RadioGroup, FormItem, TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { groupLinks, MAX_LINK_REQUIREMENTS, sameRules, type LinkRules, type RoleRequirement } from "@/discord/roleConnections";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CirclePlusIcon } from "@/icons";
import { getRole } from "@/stores";
import { reviewRoleLinks, type ReviewedLinks } from "@/stores/actions/roleLinks";
import { RoleConditions, RoleConnectionPicker } from "./RoleConditions";
import "./roleLinks.css";

export function useRoleLinks(guildId: string, role: Role | undefined) {
  const [request, setRequest] = useState(0);
  const [review, setReview] = useState<ReviewedLinks>();
  const [draft, setDraft] = useState<LinkRules>();
  const [failed, setFailed] = useState(false);
  const roleId = role?.id;
  useEffect(() => {
    if (!request || !roleId) return;
    const source = getRole(guildId, roleId);
    if (!source) return;
    let mounted = true;
    void reviewRoleLinks(guildId, source, () => mounted).then((data) => {
      if (mounted) setReview(data);
    }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [guildId, roleId, request]);
  const reload = () => {
    setReview(undefined);
    setDraft(undefined);
    setFailed(false);
    setRequest((n) => n + 1);
  };
  const dirty = !!review && !!draft && !sameRules(review.original, draft);
  const stale = !!review && review.role !== role;
  async function save() {
    if (!dirty || !review || !draft) return;
    if (stale) throw new Error(t("RW4lJz"));
    await review.save(draft);
    setReview({ ...review, original: draft });
    setDraft(undefined);
  }
  return { review, rules: draft ?? review?.original, dirty, failed, stale, save, change: setDraft, discard: () => setDraft(undefined), reload,
    open: () => { if (!request) setRequest(1); } };
}

interface Props {
  links: ReturnType<typeof useRoleLinks>;
  count?: number;
  disabled: boolean;
}
export function RoleLinks({ links, count, disabled }: Props) {
  const [picker, setPicker] = useState(false);
  const { review, rules, change } = links;
  if (links.failed || links.stale) return <div className="guildRoleLinks">
    <Text role="alert" color="text-feedback-critical">{t(links.stale ? "RW4lJz" : "Sd9D/R")}</Text>
    <Button size="small" variant="secondary" disabled={disabled} onClick={links.reload}>{t("w3ND8L")}</Button>
  </div>;
  if (!review || !rules) return <Spinner />;
  const any = rules.length > 1;
  const groups = groupLinks(rules, "any");
  const full = rules.reduce((sum, group) => sum + group.length, 0) >= MAX_LINK_REQUIREMENTS;
  const blocked = disabled || count !== 0 || full;
  function choose(rule: RoleRequirement) {
    if (blocked || !rules) return;
    change(any || !rules.length ? [...rules, [rule]] : [[...rules[0], rule]]);
    setPicker(false);
  }
  return <div className="guildRoleLinks">
    {count !== undefined && count > 0 && <InlineNotice type="warning">{t("2aFeef")}</InlineNotice>}
    {count === undefined && <Text variant="body-sm/normal" role="alert">{t("RQxHZ8")}</Text>}
    <div className="guildRoleConditionHeader">
      <Text variant="body-sm/medium">{t("nMir27")}</Text>
      {!!rules.length && <TextButton variant="critical" textVariant="body-sm/semibold" disabled={disabled} onClick={() => change([])}>{t("ntW1cc")}</TextButton>}
    </div>
    <Text variant="body-sm/normal">{tx("q5f7tK", { helpdeskArticleUrl: "https://support.discord.com/hc/articles/10388356626711" })}</Text>
    {!!rules.length && <FormItem title={t("Xs7PHX")}><RadioGroup<"any" | "all"> aria-label={t("Xs7PHX")} value={any ? "any" : "all"} disabled={disabled || groups.length < 2}
      options={[{ value: "any", label: t("W3iY58") }, { value: "all", label: t("gHXS9A") }]}
      onChange={(mode) => change(groupLinks(rules, mode))} /></FormItem>}
    {rules.map((group, i) => <Fragment key={i}>
      {i > 0 && <Text className="guildRoleOr" variant="body-xs/semibold" color="text-subtle">{t("WUsA2D")}</Text>}
      <RoleConditions group={group} apps={review.apps} disabled={disabled}
        change={(next) => change(rules.map((old) => old === group ? next : old).filter((g) => g.length > 0))} />
    </Fragment>)}
    {!full && <Button variant={rules.length ? "secondary" : "brand"} icon={rules.length ? CirclePlusIcon : undefined}
      disabled={blocked} fullWidth onClick={() => setPicker(true)}>{t("OSvW5+")}</Button>}
    {picker && !blocked && <RoleConnectionPicker rules={rules} apps={review.apps} choose={choose} close={() => setPicker(false)} />}
  </div>;
}
