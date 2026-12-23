import type { Message } from "@/discord/types";
import { MINUTE, NOW, pick, rng } from "../util";
import { E } from "./emoji";
import { G } from "./guilds";
import { Writer, image, picsum, reaction, replyTo } from "./kit";
import { CROWD } from "./users";

const SUBJECTS = ["a red fox in fresh snow", "an art deco lighthouse", "a glass city at dawn", "a cabin under the northern lights", "a portrait of a clockmaker", "koi in a moonlit pond"];
const STYLES = ["cinematic light, 35mm film", "watercolor, soft edges", "isometric, pastel colors", "studio photo, shallow depth of field"];
const SIZES = [[1024, 1024], [1456, 816], [816, 1456], [1232, 928]] as const;
const random = rng(0xb057);

const rate = Number(new URLSearchParams(globalThis.location?.search).get("busyChannel"));
export const busyChannelInterval = rate > 0 ? 1000 / rate : 0;

const buttons = (id: number, labels: string[]) =>
  ({ type: 1, components: labels.map((label) => ({ type: 2, style: 2, label, custom_id: `render:${id}:${label}` })) });

let count = 0;

function render(channel: Writer, minutesAgo: number): Message {
  const id = ++count;
  const author = pick(random, CROWD);
  const prompt = `${pick(random, SUBJECTS)}, ${pick(random, STYLES)}`;
  const last = channel.out.at(-1);
  if (id % 5 === 0) return channel.say(minutesAgo, author, `that one looks great ${E.fire} #${id}`, id % 10 === 0 && last ? replyTo(last) : {});
  if (id % 7 === 0) {
    return channel.say(minutesAgo, "pingu", "", { embeds: [{ type: "rich", title: `Queue update #${id}`, description: `**${prompt}** is waiting for a free slot.\nUse \`/info\` to see your remaining time.`,
      color: 0x5865f2, image: picsum(`queue-${id}`, 800, 450), fields: [{ name: "Position", value: `${id % 40}`, inline: true }, { name: "Mode", value: "Relaxed", inline: true }] }] });
  }
  const [width, height] = pick(random, SIZES);
  return channel.say(minutesAgo, "pingu", `**${prompt} --v 7** - <@${author.id}> (fast) #${id}`, {
    attachments: [image(`render-${id}.png`, width, height)],
    components: [buttons(id, ["U1", "U2", "U3", "U4", "Redo"]), buttons(id, ["V1", "V2", "V3", "V4"])],
    reactions: id % 3 === 0 ? [reaction(E.heart, 1 + id % 9), reaction(E.fire, 2), reaction(E.sparkles, 1)] : undefined,
  });
}

export function busyChannelMessages(): Map<string, Message[]> {
  const channel = new Writer(G.lounge.ch.showcase, G.lounge);
  for (let i = 4000; i > 0; i--) render(channel, 60 + i * 2);
  return new Map([[channel.channelId, channel.out]]);
}

export function nextBusyMessage(previous: Message | undefined): Message {
  const channel = new Writer(G.lounge.ch.showcase, G.lounge);
  if (previous) channel.out.push(previous);
  return render(channel, (NOW - Date.now()) / MINUTE);
}
