export type StandingLevel = 100 | 200 | 300 | 400 | 500;
export type AppealSignal = 0 | 1 | 2 | 3;
export interface EvidenceAttachment { id: string; filename: string; url: string; width?: number; height?: number }
export interface FlaggedMessage { id: string; content: string; attachments: EvidenceAttachment[] }
export interface Violation {
  id: string;
  description: string;
  actions: { action_type: number; descriptions: string[] }[];
  max_expiration_time?: string | null;
  has_indefinite_suspension?: boolean;
  guild_metadata?: { name: string; member_type: number };
  explainer_link?: string;
  flagged_content?: FlaggedMessage[];
  appeal_status?: { status: number } | null;
  appeal_ingestion_type?: number | null;
  is_coppa?: boolean;
  is_developer_classification?: boolean;
}
export interface AccountStanding {
  state: StandingLevel;
  violations: Violation[];
  is_dsa_eligible: boolean;
  is_appeal_eligible: boolean;
  appeal_eligibility: number[];
  manual_review_decided_underage: boolean;
}
