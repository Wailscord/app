import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { StatsSlide } from "./StatsSlide";
import type { GlobalStats, Stats, StatsScreen } from "./types";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const global_stats: GlobalStats = {
  voice: { peak_hour_utc: null }, messages: { num_words_sent: 87765 }, guilds: { guilds_by_members: [] },
  emojis: { num_emojis_sent: 10000, num_reactions_added: 15, emojis: [{ emoji: { name: "wave", id: "9" } }] },
  games: {
    games_by_players: [{ game: { id: "1", name: "Players' pick" } }, { game: { id: "2", name: "Runner-up" } }],
    new_games_by_players: [], indie_games_by_players: [{ game: { id: "3", name: "Indie pick" } }],
    games_by_stream_watch_minutes: [], num_users_played_every_day: 150,
  },
};
const personal: Stats = {
  voice: { total_voice_minutes: 0 }, messages: { num_messages_sent: 3 }, guilds: { guilds: [] },
  emojis: { num_emojis_sent: 0.3, num_emojis_sent_percentile: 98, emojis: [{ id: "8", name: "private" }] },
  games: {
    total_games_played: 2, total_days_played: 0,
    games: [{ game: { id: "30", name: "First" }, num_sessions: 1.4 }, { game: { id: "40", name: "Second" }, num_sessions: 6.8 }],
  },
  users: [{ user: { id: "5", username: "Team" } }], power: { power_level: 1 },
  sidekick: { user: { id: "6", username: "Pal" }, num_messages_sent: 1280, num_voice_minutes: 18 },
};

function render(screen: StatsScreen, stats: Stats | null) {
  return renderToStaticMarkup(<StatsSlide screen={screen} data={{ stats, global_stats, character: null }}
    onNext={vi.fn()} onBack={vi.fn()} sidekickComposer={<textarea aria-label="Private note" />} />);
}

test("a rounded-empty topic uses only global favorites, even with a personal rank", () => {
  const html = render("emoji", personal);
  expect(html).toContain("wave, number 1");
  expect(html).toContain("10,000");
  expect(html).not.toMatch(/private|top 2%/i);
});

test("the game list preserves returned order, while days played fall back independently", () => {
  expect(render("games", personal)).toMatch(/First, number 1, 1 session.*Second, number 2, 7 sessions/);
  expect(render("game_time", personal)).toContain("Players without skip days");
  const global = render("games", null);
  expect(global).toMatch(/Most popular.*Indie pick.*Biggest indie/);
  expect(global).not.toContain("Runner-up");
});

test("the sidekick composer is absent during the squad and exit steps", () => {
  expect(render("sidekick", personal)).toContain("Private note");
  expect(render("squad", personal)).not.toContain("Private note");
  const exit = render("sidekick_leave", personal);
  expect(exit).toContain("1,280 messages sent, 18 minutes in voice");
  expect(exit).not.toContain("Private note");
});
