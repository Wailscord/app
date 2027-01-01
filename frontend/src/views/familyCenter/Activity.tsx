import { useMemo, useState } from "react";
import { Heading, Modal, Spinner, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ChatIcon, CircleInformationIcon, ClockIcon, CreditCardIcon, EyeIcon, FriendsIcon, GiftIcon, PhoneCallIcon, ServerGridIcon, TextIcon } from "@/icons";
import { getLocale, t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { familyIsParent, fetchMoreFamilyActivity, retryFamilyProducts, useFamilyCenter } from "@/stores/familyCenter";
import { getCurrentUser } from "@/stores/user";
import { timestampFromId } from "@/utils";
import { familyGiftValue, familyInvoiceItem, groupFamilyActions } from "./activityData";
import { ActivityAccount, FamilyTeenPicker, GuildActivity, TopInteractions, UserActivity } from "./ActivityPeople";
import { ActivityProduct } from "./ActivityProduct";
import { FamilyError } from "./shared";
import { LinkStatus, type FamilyAction, type FamilyActivity, type FamilyGift } from "./types";
import { familyMoney } from "./money";
import "./activity.css";

const sections = [
  { type: 3, title: "kvTgWP", section: "4T3zWT", parent: "w4wmnb", teen: "foTzbd", icon: ChatIcon },
  { type: 7, title: "NMYKsh", section: "FPViWL", parent: "cqIdqZ", teen: "85PtWu", icon: CreditCardIcon },
  { type: 6, title: "eo4Fxh", section: "eGFWUd", parent: "O/AElu", teen: "O/AElu", icon: ClockIcon },
  { type: 5, title: "D7Sngz", section: "0GE4Ni", parent: "aiAhnQ", teen: "4ufgdz", icon: PhoneCallIcon },
  { type: 1, title: "kIcKAj", section: "TEvo+H", parent: "BkVb1X", teen: "mpHHfa", icon: FriendsIcon },
  { type: 2, title: "uav9Bh", section: "7feG7T", parent: "LVNgTD", teen: "TA8GFt", icon: ServerGridIcon },
  { type: 4, title: "CcrbCw", section: "rcPInc", parent: "BLgIrk", teen: "sSJauZ", icon: TextIcon },
  { type: 8, title: "ULUspo", section: "0R6I/b", parent: "nH8vlc", teen: "nH8vlc", icon: GiftIcon },
] as const;
type Section = typeof sections[number];

function description(section: Section, parent: boolean, extended: boolean) {
  if (extended && section.type === 7) return t(parent ? "MEIjba" : "6T6kjM");
  if (extended && section.type === 8) return t("KHROXa");
  return t(parent ? section.parent : section.teen);
}

function giftDescription(gift: FamilyGift, sender?: string) {
  const price = gift.price && familyMoney(gift.price);
  const when = gift.claimed ? gift.claimed_at ?? gift.offered_at : gift.offered_at;
  const date = new Intl.DateTimeFormat(getLocale(), { month: "short", day: "numeric" }).format(new Date(when));
  const status = t(gift.claimed ? "kDyllq" : "gAG45y", { date });
  return price ? `${sender ? t("o44n/1", { price, username: sender }) : price} \u2022 ${status}` : status;
}

const dates = {
  1: ["JUHIYZ", "GiswUW", "fwQgE/"], 3: ["fLBUx7", "cHHgxI", "qvKjp8"], 5: ["IHd5cZ", "wOsfxv", "oCk8c4"],
} as const;
function daysSince(event: string, limit: number) {
  return Math.min(limit, Math.max(0, Math.floor((Date.now() - timestampFromId(event)) / 86400000)));
}

interface ActivityData { log: FamilyActivity; users: ReadonlyMap<string, User> }

function ActionRow({ action, log, users }: ActivityData & { action: FamilyAction }) {
  const { display_type: type, entity_id: id } = action;
  if (type === 1 || type === 3 || type === 5) {
    const user = users.get(id);
    if (!user) return null;
    const days = daysSince(action.event_id, 999), keys = dates[type];
    return <UserActivity user={user} detail={t(days === 0 ? keys[0] : days === 1 ? keys[1] : keys[2], { days })} />;
  }
  if (type === 2 || type === 4) {
    const guild = log.guilds.find((value) => value.id === id);
    return guild ? <GuildActivity guild={guild} /> : null;
  }
  if (type === 7) {
    const invoice = log.invoices?.find((value) => value.id === id);
    const item = invoice && familyInvoiceItem(invoice);
    return invoice && item ? <ActivityProduct item={item} purchase detail={familyMoney({ amount: invoice.total, currency: invoice.currency })} /> : null;
  }
  if (type === 8) {
    const gift = log.gifts?.find((value) => value.entitlement_id === id);
    if (!gift) return null;
    const sender = gift.gifter_user_id ? users.get(gift.gifter_user_id) : undefined;
    return <ActivityProduct item={gift} detail={giftDescription(gift, sender?.global_name ?? sender?.username)} />;
  }
  return null;
}

interface ActivitySectionProps extends ActivityData {
  section: Section;
  actions: FamilyAction[];
  summary: string;
}
function ActivitySection({ section, actions, log, users, summary }: ActivitySectionProps) {
  const [shown, setShown] = useState(4), [ended, setEnded] = useState(false);
  const busy = useFamilyCenter((s) => s.busy);
  const count = log.totals?.[section.type] ?? 0;
  const value = section.type === 7 ? log.total_spend : section.type === 8 ? familyGiftValue(log.gifts) : undefined;
  const visible = actions.slice(0, shown);
  const more = async () => {
    try {
      if (shown >= actions.length && !(await fetchMoreFamilyActivity(section.type))) setEnded(true);
      else setShown((value) => value + 4);
    } catch (error) {
      if (useFamilyCenter.getState().activity?.teen_audit_log === log && !(error instanceof DOMException && error.name === "AbortError")) {
        showToast(t("Wu8BK2"), { kind: "error" });
      }
    }
  };
  return <section className="familyActionSection">
    <Text variant="body-md/semibold">{t(section.section, { count, amount: value ? familyMoney(value, true) : count })}</Text>
    <Text variant="body-md/medium" color="text-muted">{summary}</Text>
    <div className="familyActivityRows" style={{ maxHeight: 65 * visible.length }}>{visible.map((row) => <ActionRow key={row.event_id} action={row} log={log} users={users} />)}</div>
    {!ended && visible.length < count && <button className="familyActivityMore wc-focus-ring" disabled={busy != null} onClick={() => void more()}>
      {busy === `more:${section.type}` ? <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} /> : <Text variant="body-sm/semibold">{t("7dMmJY", { pageSize: Math.min(4, count - visible.length) })}</Text>}
    </button>}
  </section>;
}

function Counters({ log }: { log: FamilyActivity }) {
  return <div className="familyCounters">{sections.map(({ type, title }) => {
    if (type === 8) return null;
    const count = log.totals?.[type] ?? 0;
    const value = type === 6 ? `${count >= 60 ? `${Math.floor(count / 60)}h ` : ""}${count % 60}m` :
      type === 7 && log.total_spend ? familyMoney(log.total_spend, true) : count;
    return <div key={type}><Heading variant="heading-xxl/medium" color={count > 0 ? "text-brand" : "text-muted"}>{value}</Heading>
      <Text variant="body-sm/semibold">{t(title)}</Text></div>;
  })}</div>;
}

export function FamilyActivityView() {
  const state = useFamilyCenter(), parent = familyIsParent(state), log = state.activity?.teen_audit_log;
  const [info, setInfo] = useState(false);
  const extended = useExperimentBucket("2026-12-family-center-subscription-parental-consent") === 1;
  const groups = useMemo(() => log && groupFamilyActions(log.actions), [log]);
  const users = useMemo(() => {
    const profiles = new Map<string, User>();
    for (const user of log?.users ?? []) profiles.set(user.id, user);
    return profiles;
  }, [log?.users]);
  if (!log) return null;
  const me = getCurrentUser();
  const selected = log.teen_user_id === me?.id ? me : state.users.get(log.teen_user_id) ?? users.get(log.teen_user_id);
  const links = state.links.filter((link) => link.link_status === LinkStatus.Active);
  const multiple = parent && links.length > 1;
  const days = daysSince(log.range_start_id, extended ? 35 : 7);
  const range = parent ? days === 0 ? t("2AtcIs") : days === 1 ? t("stOECr") : t("n8n5Ba", { days }) : days === 0 ? t("g1ZX6m") : days === 1 ? t("s3qSVt") : t("f1UJiC", { days });
  const title = t(parent ? "JNLpDZ" : "q3IRal");
  const hasActivity = sections.some(({ type }) => (log.totals?.[type] ?? 0) > 0);
  return <div className="familyActivityCard">
    <div className="familyActivityTop">{!parent && <EyeIcon size="xs" />}
      <Text variant="body-sm/medium">{multiple ? range : parent ? t("Q/D/0Q") : t("7hqFl9", { activeLinks: links.length })}</Text>
      <button className="wc-focus-ring" aria-label={title} onClick={() => setInfo(true)}><CircleInformationIcon size="custom" width={15} height={15} /></button>
    </div>
    <div className="familyActivityBox">
      <div className="familyActivityAccount">{multiple ? <FamilyTeenPicker teenId={log.teen_user_id} /> :
        selected && <ActivityAccount user={selected} range={range} />}</div>
      <div className="familyActivityOverview">
        <Counters log={log} />
        <TopInteractions log={log} users={users} />
        {state.productError && <FamilyError retry={() => void retryFamilyProducts(log).catch(() => undefined)} />}
        {hasActivity ? sections.map((section) => {
          const actions = groups?.get(section.type);
          return actions && <ActivitySection key={`${log.teen_user_id}:${log.range_start_id}:${section.type}`} section={section} actions={actions} log={log} users={users} summary={description(section, parent, extended)} />;
        }) : <div className="familyEmpty"><img alt="" src={proxied("https://discord.com/assets/f47ef22a8aeff32a.svg")} />
          <Text variant="body-sm/medium" color="text-muted">{days === 0 ? t("VjIAQQ") : days === 1 ? t("2a8xHY") : t("Xt6oND", { days })}</Text></div>}
      </div>
    </div>
    {info && <Modal title={title} onClose={() => setInfo(false)}><div className="familyActivityGuide">{sections.map((section) => {
      const Icon = section.icon, size = section.type === 3 ? 18 : 22;
      return <div key={section.type}><span><Icon size="custom" width={size} height={size} /></span><div>
        <Text variant="body-sm/semibold">{t(section.title)}</Text><Text variant="body-xs/medium">{description(section, parent, extended)}</Text>
      </div></div>;
    })}</div></Modal>}
  </div>;
}
