import type { User } from "@/discord/types";

export const LinkStatus = { Pending: 1, Active: 2, Inactive: 3, Declined: 4, Expired: 5 } as const;
export const LinkType = { Parent: 1, Child: 2 } as const;
export type FamilyAgeGroup = "adult" | "teen" | "unconfirmed";
export type FamilyTab = "activity" | "requests" | "settings" | "content" | "privacy";
export type ActivityType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export interface FamilyLink {
  user_id: string;
  requestor_id: string;
  link_type: number;
  link_status: number;
  created_at: string;
  updated_at: string;
  teen_requires_parental_consent?: boolean;
}
export interface FamilyAction { event_id: string; display_type: ActivityType; entity_id: string }
export interface FamilyGuild { id: string; name: string; icon: string | null; approximate_member_count?: number; features?: string[] }
export interface FamilyPrice { amount: number; currency: string }
export interface FamilyInvoice {
  id: string;
  total: number;
  currency: string;
  invoice_items: { sku_id?: string; subscription_plan_id?: string; amount?: number }[];
}
export interface FamilyGift {
  entitlement_id: string;
  sku_id?: string;
  subscription_plan_id?: string;
  price?: FamilyPrice;
  gifter_user_id?: string;
  claimed: boolean;
  offered_at: string;
  claimed_at?: string;
}
export interface FamilyActivity {
  teen_user_id: string;
  range_start_id: string;
  totals?: Partial<Record<ActivityType, number>>;
  actions: FamilyAction[];
  users: User[];
  guilds: FamilyGuild[];
  top_user_activities?: { user_id: string; dms_sent: number; call_count: number }[];
  top_guild_activities?: { guild_id: string; messages_sent: number; call_count: number }[];
  total_spend?: FamilyPrice;
  invoices?: FamilyInvoice[];
  gifts?: FamilyGift[];
}
export interface FamilyTime { hours: number; minutes: number; seconds?: number; nanos?: number }
export interface FamilyScheduleRule {
  rule_id: string;
  label: string;
  start_time: FamilyTime;
  end_time: FamilyTime;
  days: number[];
  enabled: boolean;
}
export interface FamilySchedule { rules: FamilyScheduleRule[] }
export interface FamilyActivityResponse {
  teen_audit_log?: FamilyActivity;
  spending_limit?: FamilyPrice | null;
  monthly_purchases?: { total_amount: number; currency: string } | null;
  subscription_purchases_allowed?: boolean | null;
  restricted_schedule?: FamilySchedule | null;
}
export interface FamilyInitialResponse extends FamilyActivityResponse {
  linked_users: FamilyLink[];
  users: User[];
  age_group?: FamilyAgeGroup | null;
}
export interface FamilyLinkedResponse { linked_users: FamilyLink[]; users: User[] }
export interface FamilyIdentity { id: string; username: string; global_name?: string | null; avatar: string | null }
export type FamilyPrerequisites =
  | { ready: unknown; teen_identity?: FamilyIdentity }
  | { invalid_link_code: unknown }
  | { already_connected: unknown }
  | { verified_teen_blocked: unknown }
  | { requires_adult_verification: unknown; teen_identity?: FamilyIdentity };
export type FamilyConsents = Partial<Record<"usage_statistics" | "personalization", { consented: boolean }>>;
export interface FamilyControlledSettings {
  privacy?: {
    defaultGuildsRestricted?: boolean;
    defaultGuildsRestrictedV2?: boolean;
    defaultMessageRequestRestricted?: boolean;
    friendSourceFlags?: number;
    dropsOptedOut?: boolean;
    quests3pDataOptedOut?: boolean;
    [field: string]: unknown;
  };
  textAndImages?: {
    explicitContentFilter?: number;
    explicitContentSettings?: { explicitContentGuilds?: number; explicitContentFriendDm?: number; explicitContentNonFriendDm?: number };
    goreContentSettings?: { goreContentGuilds?: number; goreContentFriendDm?: number; goreContentNonFriendDm?: number };
    [field: string]: unknown;
  };
  safetySettings?: {
    spendingLimitSettings?: { oneTimePurchaseLimit?: { amount: string; currency: string } };
    subscriptionPurchasesAllowed?: boolean;
    [field: string]: unknown;
  };
  [section: string]: unknown;
}
export interface FamilySettingsResponse { settings: string | null; consents: FamilyConsents }
