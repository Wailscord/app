import { Button, Heading, Modal } from "@/components/common";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { useChannel, useGuild } from "@/stores";
import { assetURL } from "@/utils";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useStreamFeedback } from "./streamFeedback";

const limitedHelp = "https://support.discord.com/hc/en-us/articles/6461420677527-Limited-Access-FAQ";
const streamHelp = "https://support.discord.com/hc/articles/360040816151";

export function StreamPrompt({ channelId }: { channelId: string }) {
  const prompt = useStreamFeedback((s) => s.prompt);
  const channel = useChannel(channelId);
  const guild = useGuild(channel?.guild_id);
  const hidden = useStreamerMode(hidePersonalInformation);
  if (!prompt || prompt.channelId !== channelId || !channel) return null;
  const full = prompt.kind === "full";
  const close = () => useStreamFeedback.setState({ prompt: undefined });
  if (prompt.kind === "failed") return <Modal title={t("rSlOep")} size="small" onClose={close}
    subtitle={<StreamHelp />} footer={<Button autoFocus onClick={close}>{t("4EGMWL")}</Button>}>
    <p className="streamErrorCode body-md/medium">{t("ejOT95", { errorCode: "2001" })}</p>
  </Modal>;
  const name = !hidden ? guild?.name : undefined;
  return <Modal title={t(full ? "GzjdO5" : "kJwpBW")} size="small" onClose={close}
    subtitle={full ? t("VVZDBL") : tx(name ? "jn0Xyx" : "ZqkXsC", {
      guildName: name, helpdeskArticle: limitedHelp, $link: (children, key) => <a key={key} {...contentLink(limitedHelp)}>{children}</a>,
    })} footer={<Button autoFocus onClick={close}>{t("BddRzS")}</Button>}>
    {full && <p className="streamErrorCode body-md/medium">{t("ejOT95", { errorCode: "2010" })}</p>}
  </Modal>;
}

function StreamHelp() {
  return tx("sXsgsP", { helpUrl: streamHelp,
    $link: (children, key) => <a key={key} {...contentLink(streamHelp)}>{children}</a> });
}

export function StreamFailure({ kind, focused, close }: { kind: "failed" | "closed"; focused: boolean; close(): void }) {
  if (kind === "closed") return <div className="streamEnded theme-dark" role="status">
    {focused && <div className="streamEndedArt" style={{ backgroundImage: `url("${assetURL("422703837071ae97.svg")}")` }} />}
    <Heading variant={focused ? "heading-lg/medium" : "heading-sm/medium"}>{t("Kb4Ukp")}</Heading>
    <Button size={focused ? "medium" : "small"} variant="secondary" onClick={close}>{t("4EGMWL")}</Button>
  </div>;
  return <div className="streamNotice body-md/semibold" role="status">
    {t("rSlOep")}
    <span className="streamErrorCode body-sm/semibold">{t("ejOT95", { errorCode: "2001" })}</span>
    <span className="streamHelp body-sm/medium"><StreamHelp /></span>
    <Button size="small" variant="secondary" onClick={close}>{t("4EGMWL")}</Button>
  </div>;
}
