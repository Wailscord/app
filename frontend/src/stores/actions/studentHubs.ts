import { t, type MessageKey } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { DiscordService } from "@/platform/native";
import { getChannel } from "../channel";
import { getGuild } from "../guild";
import { usableInvite, type Invite } from "./guilds";
import { DiscordAPIError, responseInSession } from "./messages";
import type { PrivatePanelSession } from "./privatePanelSession";

const lookupPath = "/guilds/automations/email-domain-lookup";
const landingPage = "884924873015689226";
const hubId = (id: unknown): id is string => snowflake(id) && id !== landingPage;

type Signup = (school: string) => Promise<string>;
interface Verification {
  kind: "pin";
  email: string;
  resend(): Promise<void>;
  verify(code: string): Promise<string>;
}
interface School {
  id: string;
  name: string;
  icon: string | null;
  select(): Promise<Verification>;
}
export type HubLookup = Verification | { kind: "select"; schools: School[]; signup: Signup } | { kind: "waitlist"; signup: Signup };

interface LookupResponse {
  has_matching_guild?: boolean;
  guild_id?: string;
  guild?: { id?: string };
  guilds_info?: { id: string; name?: string; icon?: string | null }[];
}

class HubError extends Error {
  constructor(readonly key: MessageKey) { super(key); }
}

export function studentHubError(error: unknown, action: "email" | "verify" | "other") {
  if (error instanceof HubError) return t(error.key);
  if (error instanceof DiscordAPIError) {
    if (error.status === 429) return t("GX91jv");
    if (error.status === 400 && action === "verify") return t("Y11a2u");
    if (error.status === 400 && action === "email") return t("0jZObP");
  }
  return t("+gWbn7");
}

export interface InvitedSchool { id: string; name: string; count?: number; expires: number }

export async function invitedSchool(session: PrivatePanelSession, guildId: string, code: string): Promise<InvitedSchool | undefined> {
  session.assertCurrent();
  if (!snowflake(guildId) || !/^[\w-]{1,128}$/.test(code)) throw new HubError("kux01N");
  const { body, status } = await responseInSession(DiscordService.resolveInvite<Invite>(code, code));
  session.assertCurrent();
  if (status !== 200 || !body || body.code !== code || body.target_type != null || body.guild_scheduled_event || body.roles?.length) {
    throw new HubError("kux01N");
  }
  const guild = body.guild ?? getGuild(getChannel(body.channel?.id)?.guild_id);
  if (!guild || guildId !== landingPage && guild.id !== guildId || !usableInvite(body.guild ? body : { ...body, guild })) throw new HubError("kux01N");
  if (guild.id === landingPage) return;
  if (!guild.name?.trim() || !Array.isArray(guild.features) || !guild.features.includes("HUB")) throw new HubError("kux01N");
  const count = body.approximate_member_count;
  return { id: guild.id, name: guild.name, count: count != null && Number.isSafeInteger(count) && count >= 0 ? count : undefined,
    expires: body.expires_at == null ? Infinity : Date.parse(body.expires_at) };
}

export async function lookupStudentHub(session: PrivatePanelSession, input: string, invited?: InvitedSchool): Promise<HubLookup> {
  const email = input.trim();
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) throw new HubError("0jZObP");

  function checkInvite() {
    if (invited && (!hubId(invited.id) || !(invited.expires > Date.now()))) throw new HubError("kux01N");
  }

  async function send(id?: string) {
    const response = await session.request<LookupResponse>("POST", lookupPath, {
      email, ...(id ? { guild_id: id } : {}), allow_multiple_guilds: true, use_verification_code: true,
    }, undefined, checkInvite);
    session.assertCurrent();
    if (id && (response?.has_matching_guild === false || response?.guild_id != null && response.guild_id !== id ||
      response?.guild?.id != null && response.guild.id !== id ||
      response?.guilds_info?.length && !response.guilds_info.some((guild) => guild?.id === id))) throw new HubError("u/xsK9");
    return response;
  }

  async function signup(input: string) {
    const school = input.trim();
    if (!school) throw new HubError("eczHal");
    await session.request("POST", "/hub-waitlist/signup", { email, school });
    session.assertCurrent();
    return school;
  }

  function verification(id: string): Verification {
    let nextSend = Date.now() + 1000;
    return {
      kind: "pin", email,
      async resend() {
        session.assertCurrent();
        if (Date.now() < nextSend) throw new HubError("GX91jv");
        nextSend = Date.now() + 1000;
        await send(id);
      },
      async verify(input) {
        const code = input.trim();
        if (!code || /\s/.test(code)) throw new HubError("Y11a2u");
        const result = await session.request<{ guild?: { id?: string } }>("POST", `${lookupPath}/verify-code`, { code, guild_id: id, email }, undefined, checkInvite);
        session.assertCurrent();
        if (result?.guild?.id !== id) throw new HubError("u/xsK9");
        return id;
      },
    };
  }

  async function select(id: string) {
    await send(id);
    return verification(id);
  }

  if (invited) return select(invited.id);
  const result = await send();
  const matches = result?.guilds_info;
  if (result?.has_matching_guild === true) {
    const id = result.guild_id ?? result.guild?.id ?? (matches?.length === 1 ? matches[0]?.id : undefined);
    if (!hubId(id) || result.guild?.id != null && result.guild.id !== id ||
      matches?.length && !matches.some((match) => match?.id === id)) throw new HubError("u/xsK9");
    return verification(id);
  }
  if (!Array.isArray(matches) || result.has_matching_guild != null && result.has_matching_guild !== false) throw new HubError("u/xsK9");
  if (!matches.length) return { kind: "waitlist", signup };
  if (matches.some((match) => !hubId(match?.id))) throw new HubError("u/xsK9");
  if (matches.length === 1) return select(matches[0].id);
  const schools = matches.map(({ id, name, icon }) => {
    if (typeof name !== "string" || !name.trim()) throw new HubError("u/xsK9");
    return { id, name, icon: typeof icon === "string" && /^[\w-]+$/.test(icon) ? icon : null, select: () => select(id) };
  });
  return { kind: "select", schools, signup };
}
