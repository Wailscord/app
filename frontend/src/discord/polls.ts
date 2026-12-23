import type { Member, Message, Poll } from "./types";

export function isPollMessage(message: Message | undefined): message is Message & { poll: Poll } {
  return message?.poll != null && message.poll.answers.length > 0 && message.state == null &&
    message.message_reference?.type !== 1 && !message.message_snapshots?.length;
}

export function isPollClosed(poll: Poll, now = Date.now()): boolean {
  return poll.results?.is_finalized === true || (poll.expiry != null && !(Date.parse(poll.expiry) > now));
}

export function validPollVotes(poll: Poll, ids: unknown): ids is number[] {
  return Array.isArray(ids) && (poll.allow_multiselect || ids.length <= 1) && ids.length <= poll.answers.length &&
    ids.every((id, index) => ids.indexOf(id) === index && poll.answers.some((answer) => answer.answer_id === id));
}

const QUARANTINE_FLAGS = (1 << 7) | (1 << 8) | (1 << 10);

export function canMemberInteract(member: Member): boolean {
  return !member.pending && ((member.flags ?? 0) & QUARANTINE_FLAGS) === 0 &&
    (member.communication_disabled_until == null || Date.parse(member.communication_disabled_until) <= Date.now());
}
