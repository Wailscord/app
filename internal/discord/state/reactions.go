package state

import (
	"encoding/json"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type reactionEvent struct {
	ChannelID   snowflake.ID `json:"channel_id"`
	MessageID   snowflake.ID `json:"message_id"`
	UserID      snowflake.ID `json:"user_id"`
	Emoji       types.Emoji  `json:"emoji"`
	BurstColors []string     `json:"burst_colors"`
	Type        int          `json:"type"`
}

func (s *State) onReactionAdd(data json.RawMessage) error {
	return s.applyReaction(data, true)
}

func (s *State) onReactionRemove(data json.RawMessage) error {
	return s.applyReaction(data, false)
}

func (s *State) applyReaction(data json.RawMessage, add bool) error {
	var e reactionEvent
	if err := json.Unmarshal(data, &e); err != nil {
		return err
	}
	if e.Type != types.ReactionNormal && e.Type != types.ReactionBurst {
		return nil
	}
	isDM := s.channels[e.ChannelID].Type == types.ChannelDM
	me := e.UserID == s.me.ID
	return s.editReactions(e.ChannelID, e.MessageID, func(rs []types.Reaction) []types.Reaction {
		if add {
			return addReaction(rs, e.Emoji, me, e.Type, e.BurstColors, isDM)
		}
		return removeReaction(rs, e.Emoji, me, e.Type)
	})
}

func (s *State) onReactionAddMany(data json.RawMessage) error {
	var e struct {
		ChannelID snowflake.ID `json:"channel_id"`
		MessageID snowflake.ID `json:"message_id"`
		Reactions []struct {
			Users []snowflake.ID `json:"users"`
			Emoji types.Emoji    `json:"emoji"`
			Type  int            `json:"type"`
		} `json:"reactions"`
	}
	if err := json.Unmarshal(data, &e); err != nil {
		return err
	}
	return s.editReactions(e.ChannelID, e.MessageID, func(rs []types.Reaction) []types.Reaction {
		for _, r := range e.Reactions {
			for _, u := range r.Users {
				rs = addReaction(rs, r.Emoji, u == s.me.ID, r.Type, nil, false)
			}
		}
		return rs
	})
}

func (s *State) onReactionRemoveAll(data json.RawMessage) error {
	var e reactionEvent
	if err := json.Unmarshal(data, &e); err != nil {
		return err
	}
	return s.editReactions(e.ChannelID, e.MessageID, func([]types.Reaction) []types.Reaction {
		return []types.Reaction{}
	})
}

func (s *State) onReactionRemoveEmoji(data json.RawMessage) error {
	var e reactionEvent
	if err := json.Unmarshal(data, &e); err != nil {
		return err
	}
	return s.editReactions(e.ChannelID, e.MessageID, func(rs []types.Reaction) []types.Reaction {
		out := rs[:0:0]
		for _, r := range rs {
			if !r.Emoji.Same(&e.Emoji) {
				out = append(out, r)
			}
		}
		return out
	})
}

func (s *State) editReactions(channelID, messageID snowflake.ID, f func([]types.Reaction) []types.Reaction) error {
	return s.editMessage(channelID, messageID, func(m types.Message, o obj) error {
		return o.set("reactions", f(m.Reactions))
	})
}

func addReaction(rs []types.Reaction, emoji types.Emoji, me bool, typ int, colors []string, isDM bool) []types.Reaction {
	out := make([]types.Reaction, 0, len(rs)+1)
	found := false
	for _, r := range rs {
		if !r.Emoji.Same(&emoji) {
			out = append(out, r)
			continue
		}
		found = true
		if isDM && !me && alreadyCounted(r, typ) {
			out = append(out, r)
			continue
		}
		switch typ {
		case types.ReactionBurst:
			if me && r.MeBurst {
				break
			}
			r.BurstCount++
			r.CountDetails.Burst = r.BurstCount
			r.MeBurst = me || r.MeBurst
			if len(r.BurstColors) == 0 {
				r.BurstColors = colors
			}
		case types.ReactionVote:
			if !(me && r.MeVote) {
				r.CountDetails.Vote++
			}
			r.MeVote = me || r.MeVote
		default:
			if me && r.Me {
				break
			}
			r.Count++
			r.CountDetails.Normal = r.Count
			r.Me = me || r.Me
		}
		out = append(out, r)
	}
	if found {
		return out
	}
	n := types.Reaction{Emoji: emoji, BurstColors: []string{}}
	switch typ {
	case types.ReactionBurst:
		n.MeBurst, n.BurstCount, n.CountDetails.Burst = me, 1, 1
		if colors != nil {
			n.BurstColors = colors
		}
	case types.ReactionVote:
		n.MeVote, n.CountDetails.Vote = me, 1
	default:
		n.Me, n.Count, n.CountDetails.Normal = me, 1, 1
	}
	return append(out, n)
}

func alreadyCounted(r types.Reaction, typ int) bool {
	switch typ {
	case types.ReactionBurst:
		return r.BurstCount-boolInt(r.MeBurst) >= 1
	case types.ReactionVote:
		return r.CountDetails.Vote-boolInt(r.MeVote) >= 1
	default:
		return r.Count-boolInt(r.Me) >= 1
	}
}

func removeReaction(rs []types.Reaction, emoji types.Emoji, me bool, typ int) []types.Reaction {
	out := make([]types.Reaction, 0, len(rs))
	for _, r := range rs {
		if !r.Emoji.Same(&emoji) {
			out = append(out, r)
			continue
		}
		switch typ {
		case types.ReactionBurst:
			if !(me && !r.MeBurst) {
				r.BurstCount--
			}
			r.MeBurst = !me && r.MeBurst
			r.CountDetails.Burst = r.BurstCount
		case types.ReactionVote:
			if !(me && !r.MeVote) {
				r.CountDetails.Vote--
			}
			r.MeVote = !me && r.MeVote
		default:
			if !(me && !r.Me) {
				r.Count--
			}
			r.Me = !me && r.Me
			r.CountDetails.Normal = r.Count
		}
		if r.Count <= 0 && r.BurstCount <= 0 && r.CountDetails.Normal <= 0 &&
			r.CountDetails.Burst <= 0 && r.CountDetails.Vote <= 0 {
			continue
		}
		out = append(out, r)
	}
	return out
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

type pollVoteEvent struct {
	ChannelID snowflake.ID `json:"channel_id"`
	MessageID snowflake.ID `json:"message_id"`
	UserID    snowflake.ID `json:"user_id"`
	AnswerID  int          `json:"answer_id"`
}

func (s *State) onPollVoteAdd(data json.RawMessage) error {
	return s.applyPollVote(data, true)
}

func (s *State) onPollVoteRemove(data json.RawMessage) error {
	return s.applyPollVote(data, false)
}

func (s *State) applyPollVote(data json.RawMessage, add bool) error {
	var e pollVoteEvent
	if err := json.Unmarshal(data, &e); err != nil {
		return err
	}
	me := e.UserID == s.me.ID
	return s.editMessage(e.ChannelID, e.MessageID, func(_ types.Message, o obj) error {
		poll, err := o.child("poll")
		if err != nil || poll == nil {
			return err
		}
		results, err := poll.child("results")
		if err != nil {
			return err
		}
		if results == nil {
			results = obj{"is_finalized": json.RawMessage("false")}
		}
		var counts []types.PollAnswerCount
		if results.has("answer_counts") {
			if err := json.Unmarshal(results["answer_counts"], &counts); err != nil {
				return err
			}
		}
		counts = tallyVote(counts, e.AnswerID, me, add)
		if err := results.set("answer_counts", counts); err != nil {
			return err
		}
		poll["results"] = results.raw()
		o["poll"] = poll.raw()
		return nil
	})
}

func tallyVote(counts []types.PollAnswerCount, answer int, me, add bool) []types.PollAnswerCount {
	for i, c := range counts {
		if c.ID != answer {
			continue
		}
		if add {
			if !(me && c.MeVoted) {
				c.Count++
			}
			c.MeVoted = me || c.MeVoted
		} else {
			if !(me && !c.MeVoted) {
				c.Count--
			}
			c.MeVoted = !me && c.MeVoted
		}
		if c.Count <= 0 {
			return append(counts[:i:i], counts[i+1:]...)
		}
		counts[i] = c
		return counts
	}
	if add {
		counts = append(counts, types.PollAnswerCount{ID: answer, Count: 1, MeVoted: me})
	}
	if counts == nil {
		counts = []types.PollAnswerCount{}
	}
	return counts
}
