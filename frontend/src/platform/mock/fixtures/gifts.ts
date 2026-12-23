import type { Message, User } from "@/discord/types";
import { MessageFlags } from "@/views/chat/constants";
import { DAY, NOW, iso } from "../util";
import { DMS, type RelationshipFixture } from "./dms";
import { E } from "./emoji";
import { BOOST_FIXTURE } from "./guildBoosts";
import { Writer } from "./kit";
import { ME, U } from "./users";

export function giftSender({ id, username, global_name, discriminator, avatar }: User) {
  return { id, username, global_name, discriminator, avatar };
}

export const GIFT_APPLICATION_ID = "521842831262875670";
const rowan = { id: "400000000000000021", username: "Rowan", global_name: null, discriminator: "0", avatar: null };
const promotion = { id: "400000000000000022" };
const quarter = "642251038925127690";

export interface GiftLink {
  code: string;
  user: { id: string };
  sku_id: string;
  subscription_plan_id: string | null;
  gift_style: number | null;
  uses: number;
  max_uses: number;
  gift_subscription_agreement: { renews: boolean } | null;
  expires_at: string;
}

export interface GiftPreview extends GiftLink {
  user: User;
  flags: number;
  redeemed: boolean;
  promotion: { id: string } | null;
}

export function receivedGifts(mode: string | null, messages: Map<string, Message[]>, relationships: RelationshipFixture[]) {
  const gifts = new Map<string, GiftPreview>();
  const expires_at = iso(NOW + DAY);
  function add(code: string, sender: User, options?: Partial<GiftPreview>) {
    gifts.set(code, {
      code, user: giftSender(sender), sku_id: BOOST_FIXTURE.nitroSKU, flags: 4,
      uses: 0, max_uses: 1, redeemed: false, expires_at, gift_style: null,
      subscription_plan_id: BOOST_FIXTURE.nitroMonthly, gift_subscription_agreement: null, promotion: null,
      ...options,
    });
    return `https://discord.gift/${code}`;
  }
  add("MOCK1234GIFT", rowan);
  add("OPEN1234GIFT", rowan, { gift_style: 1, subscription_plan_id: quarter });
  add("AUTO1234GIFT", rowan, { gift_subscription_agreement: { renews: true } });
  add("DEAD1234GIFT", rowan);
  add("DEAL1234PROM", rowan, { promotion });
  if (!mode?.startsWith("chat-")) return gifts;

  const dm = new Writer(DMS.nova.id, null);
  const plain = () => add("NOVA1234GIFT", U.nova);
  switch (mode) {
    case "chat-plain":
    case "chat-gift-back":
      dm.say(0, "nova", plain());
      break;
    case "chat-wrapped":
      dm.say(0, "nova", "Happy birthday, Wren!", {
        type: 41, embeds: [{ type: "gift", url: add("WRAP1234GIFT", U.nova, { gift_style: 5, subscription_plan_id: quarter }) }],
        gift_info: { emoji: { name: E.tada }, sound: { id: "6" } },
      });
      break;
    case "chat-promotion": dm.say(0, "nova", "https://promos.discord.gg/DEAL1234PROM"); break;
    case "chat-invalid": dm.say(0, "nova", "https://discord.gift/VOID1234GIFT"); break;
    case "chat-expired": dm.say(0, "nova", add("LATE1234GIFT", U.nova, { expires_at: iso(NOW - DAY) })); break;
    case "chat-self-expired": dm.say(0, giftSender(ME), add("SELF1234GIFT", ME, { expires_at: iso(NOW - DAY) })); break;
    case "chat-self": dm.say(0, giftSender(ME), "https://discord.gift/OfflineGift00001"); break;
    case "chat-claimed": dm.say(0, "nova", add("DONE1234GIFT", U.nova, { uses: 1, redeemed: true })); break;
    case "chat-exhausted": dm.say(0, "nova", add("USED1234GIFT", U.nova, { uses: 1 })); break;
    case "chat-multiple":
      dm.say(0, "nova", `${plain()}\n${add("MORE1234GIFT", U.nova, { uses: 1, max_uses: 3 })}`);
      break;
    case "chat-spoiler": dm.say(0, "nova", `||${plain()}||`); break;
    case "chat-disabled": dm.say(0, "nova", add("CARD1234GIFT", U.nova, { flags: 1 })); break;
    case "chat-premium": dm.say(0, "nova", add("SUBS1234GIFT", U.nova, { flags: 2 })); break;
    case "chat-recurring": dm.say(0, "nova", add("NEXT1234GIFT", U.nova, { gift_subscription_agreement: { renews: true } })); break;
    case "chat-blocked": {
      const peer = relationships.find((row) => row.user_id === U.nova.id);
      if (peer) peer.type = 2;
      dm.say(0, "nova", plain());
      break;
    }
    case "chat-suppressed": dm.say(0, "nova", plain(), { flags: MessageFlags.SUPPRESS_EMBEDS }); break;
  }
  messages.get(dm.channelId)?.push(...dm.out);
  return gifts;
}
