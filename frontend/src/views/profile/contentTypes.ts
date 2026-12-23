import type { ApplicationRecord } from "@/discord/games";

export type ProfileContentSection = "widgets" | "wishlist";
export type ProfileReadState = Partial<Record<ProfileContentSection, number>>;
export interface ProfileGame { game_id: string; comment?: string | null; tags?: string[] | null }
export interface ProfileClip {
  id: string;
  file_id: string;
  local_clip_id?: string | null;
  clip_events_timeline?: unknown;
  game_id?: string;
  title?: string | null;
  video_url?: string;
  thumbnail_url?: string;
}
export interface BoardClipUpload {
  local_clip_id: string;
  game_id: string;
  title?: string;
  upload_filename?: string;
}
export type BoardClip = ProfileClip | BoardClipUpload;
export interface ProfileWidget {
  id: string;
  updated_at?: string;
  data: { type: "application"; application_id: string }
    | { type: "current_games" | "favorite_games" | "played_games" | "want_to_play_games"; games: ProfileGame[] }
    | { type: "clips_gallery"; clips: BoardClip[] };
}

export interface WishlistItem {
  sku_id: string;
  sku_product_line: number;
  sku_name: string;
  is_owned?: boolean;
  added_at?: string;
  shop_unpublished_at?: string | null;
  sku?: Record<string, unknown>;
  collectibles_item?: Record<string, unknown>;
  bundle_items?: Record<string, unknown>[];
}
export interface ProfileWishlist {
  id: string;
  user_id: string;
  wishlist_items: WishlistItem[];
  applications?: ApplicationRecord[];
  storefront_pricing?: unknown;
}
