export interface ActivityTrait {
  type: number;
  is_live?: boolean;
  first_time?: boolean;
  duration_seconds?: number;
  range?: number;
  resurrected_last_played?: string;
  marathon?: number;
  streak_count_days?: number;
  trending?: number;
  count?: number;
}

interface Artist { name: string; external_id?: string }
interface Media {
  provider: number;
  media_type?: number;
  title?: string;
  parent_title?: string;
  artists?: Artist[];
  external_id?: string;
  external_parent_id?: string;
  image_url?: string;
}
interface Game { application_id: string; game_name: string; platform?: number }
interface Show {
  application_id: string;
  media_title: string;
  media_subtitle?: string;
  media_assets_large_image?: string;
  media_assets_large_text?: string;
  url?: string;
}

interface Entry<T extends number, E> {
  id: string;
  original_id?: string;
  author_type: 1;
  author_id: string;
  channel_id?: string;
  participants: string[];
  content_type: T;
  expires_at?: string;
  traits: ActivityTrait[];
  extra: E & { type?: string };
}

export type MemberActivityEntry =
  | Entry<1, Game>
  | Entry<2, Show>
  | Entry<3, Game>
  | Entry<5, { entries: { media: Media }[] }>
  | Entry<6, { media: Media; artist: Artist }>
  | Entry<8, { application_id: string; activity_name: string }>;

export function activityIsLive(entry: MemberActivityEntry): boolean {
  return entry.traits.some((trait) => trait.type === 3 && trait.is_live);
}
