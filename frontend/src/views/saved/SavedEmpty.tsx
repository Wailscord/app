import { Avatar, Text, cx } from "@/components/common";
import { BookmarkIcon, ClockIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { messageTimestamp } from "@/utils/dates";

const content = "https://cdn.discordapp.com/assets/content/";
const wumpus = `${content}2532e8cd0600ccfbc61ff81c21959bde90a6645d0e71644a92f6cde5bfc48439.png`;
const artwork = {
  bookmarks: `${content}bd0327359da757ec3765798e53afa43e172da33e2255bf985c3667f9ff57c8cb.svg`,
  reminders: `${content}995c79565fdbe049160aefe22dc300af4abbae1146c475d5f8b3b8c85173aabc.svg`,
};
const samples = ["h+KPxy", "63EVpI", "KT/TDX"] as const;

export function SavedEmpty({ reminders }: { reminders: boolean }) {
  const actions = [
    { icon: BookmarkIcon, label: t("tpxJto"), highlighted: !reminders },
    { icon: ClockIcon, label: t("mJ3P0N"), highlighted: reminders },
  ];
  return <div className="savedEmpty">
    <img className="savedEmptyArt" src={proxied(reminders ? artwork.reminders : artwork.bookmarks)} alt="" />
    <Text variant="heading-xl/semibold" color="text-default" className="savedEmptyTitle">{t(reminders ? "5Iw19e" : "93WOd1")}</Text>
    <Text variant="body-sm/medium" color="text-subtle" className="savedEmptyBody">{tx(reminders ? "E+qms7" : "legvTg", { itemName: t(reminders ? "mJ3P0N" : "tpxJto") })}</Text>
    <div className="savedDemo" aria-hidden>
      {samples.map((key, index) => <div key={key} className={cx("savedDemoMessage", !index && "savedDemoFirst")}>
        {!index && <><Avatar size={40} src={proxied(wumpus)} />
          <div className="savedDemoAuthor"><Text variant="body-md/medium" color="text-strong">{t("cqpybK")}</Text>
            <Text variant="body-xs/normal" color="text-muted">{messageTimestamp(new Date())}</Text></div></>}
        <Text variant="body-md/normal">{t(key)}</Text>
        {!index && <div className="savedDemoMenu">{actions.map(({ icon: Icon, label, highlighted }) => <div key={label} data-highlighted={highlighted || undefined}>
          <Icon size="xs" /><Text variant="body-sm/medium" color="text-default">{label}</Text>
        </div>)}</div>}
      </div>)}
    </div>
  </div>;
}
