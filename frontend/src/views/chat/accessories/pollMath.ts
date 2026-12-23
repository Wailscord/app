import type { Poll, User } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";

type AnswerCounts = NonNullable<Poll["results"]>["answer_counts"];

export function totalVotes(counts: AnswerCounts): number {
  return counts.reduce((sum, answer) => sum + answer.count, 0);
}

export function pollPercentages(counts: AnswerCounts): { total: number; percentages: Map<number, number> } {
  const total = totalVotes(counts);
  return { total, percentages: new Map(counts.map((answer) => [answer.id, total === 0 ? 0 : Math.round(answer.count / total * 100)])) };
}

export function appendPollVoters(previous: User[], page: User[], count: number, limit: number) {
  const after = previous.at(-1)?.id;
  const seen = new Set<string>();
  const fresh = page.filter(({ id }) => {
    if (compareIds(id, after) <= 0 || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const users = previous.length ? previous.concat(fresh) : fresh;
  return { users, hasMore: page.length === limit && fresh.length > 0 && users.length < count };
}
