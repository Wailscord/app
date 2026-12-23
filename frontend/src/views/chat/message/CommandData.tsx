import { useEffect, useState, type ReactNode } from "react";
import type { Channel } from "@/discord/types";
import { Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { getChannel, getMember, getRole, getUser } from "@/stores";
import { api } from "@/stores/actions/messages";
import { displayName } from "@/utils";
import { openUserProfileModal } from "@/views/profile";

interface OptionSpec { name: string; name_localized?: string; choices?: { name: string; name_localized?: string; value: string | number }[]; options?: OptionSpec[] }
interface Option { type: number; name: string; value?: string | number | boolean; options?: Option[] }
interface CommandInput { name: string; options?: Option[]; application_command?: OptionSpec }

const SUB_COMMAND = 1, SUB_COMMAND_GROUP = 2, USER = 6, CHANNEL = 7, ROLE = 8, MENTIONABLE = 9, ATTACHMENT = 11;

function userMention(id: string, channel: Channel): ReactNode {
  const user = getUser(id);
  return user && <button type="button" className="mention interactive" onClick={() => openUserProfileModal(id, channel.guild_id)}>
    @{displayName(user, getMember(channel.guild_id, id))}
  </button>;
}

function roleMention(id: string, channel: Channel): ReactNode {
  const role = channel.guild_id && getRole(channel.guild_id, id);
  return role && <span className="mention">@{role.name}</span>;
}

function optionValue({ type, value }: Option, spec: OptionSpec | undefined, channel: Channel): ReactNode {
  if (value == null) return null;
  const id = String(value);
  const target = type === CHANNEL ? getChannel(id) : undefined;
  if (target) return <span className="mention">#{target.name}</span>;
  if (type === ATTACHMENT) return t("nONJVc");
  const mention = type === USER ? userMention(id, channel) : type === ROLE ? roleMention(id, channel)
    : type === MENTIONABLE ? roleMention(id, channel) ?? userMention(id, channel) : undefined;
  if (mention) return mention;
  const choice = spec?.choices?.find((entry) => entry.value === value);
  return choice?.name_localized ?? choice?.name ?? id;
}

function Options({ options, specs, channel }: { options?: Option[]; specs?: OptionSpec[]; channel: Channel }) {
  return options?.map((option) => {
    const spec = specs?.find((entry) => entry.name === option.name);
    const name = spec?.name_localized ?? option.name;
    if (option.type === SUB_COMMAND || option.type === SUB_COMMAND_GROUP) return <span key={option.name}>
      {" "}<strong>{name}</strong><Options options={option.options} specs={spec?.options} channel={channel} />
    </span>;
    return <span key={option.name}> <strong>{name}: </strong>{optionValue(option, spec, channel)}</span>;
  });
}

export function CommandData({ channel, messageId }: { channel: Channel; messageId: string }) {
  const [data, setData] = useState<CommandInput | "error">();
  useEffect(() => {
    let closed = false;
    api<CommandInput>("GET", `/channels/${channel.id}/messages/${messageId}/interaction-data`)
      .then((value) => { if (!closed) setData(value); }, () => { if (!closed) setData("error"); });
    return () => { closed = true; };
  }, [channel.id, messageId]);
  if (!data) return <div className="commandData"><Spinner type="spinningCircle" /></div>;
  if (data === "error") return <div className="commandData"><Text role="alert">{t("F8FvUy")}</Text></div>;
  return <div className="commandData body-md/normal">
    <strong>/{data.application_command?.name_localized ?? data.name}</strong>
    <Options options={data.options} specs={data.application_command?.options} channel={channel} />
  </div>;
}
