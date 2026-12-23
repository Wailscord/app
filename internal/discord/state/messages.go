package state

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type msgCache struct {
	ids         []snowflake.ID
	ephemeral   []snowflake.ID
	byID        map[snowflake.ID]types.Message
	downloadRev uint64
}

func (c *msgCache) put(m types.Message, limit int) {
	old, exists := c.byID[m.ID]
	if exists && (old.Flags^m.Flags)&types.MessageFlagEphemeral != 0 {
		if old.Flags&types.MessageFlagEphemeral != 0 {
			return
		}
		c.remove(m.ID)
		exists = false
	}
	c.byID[m.ID] = m
	if exists {
		return
	}
	if m.Flags&types.MessageFlagEphemeral != 0 {
		c.ephemeral = append(c.ephemeral, m.ID)
		if len(c.ephemeral) > 50 {
			delete(c.byID, c.ephemeral[0])
			c.ephemeral = slices.Delete(c.ephemeral, 0, 1)
		}
		return
	}
	i, _ := slices.BinarySearch(c.ids, m.ID)
	c.ids = slices.Insert(c.ids, i, m.ID)
	c.trim(limit)
}

func (c *msgCache) remove(id snowflake.ID) {
	m, ok := c.byID[id]
	if !ok {
		return
	}
	delete(c.byID, id)
	if m.Flags&types.MessageFlagEphemeral != 0 {
		i := slices.Index(c.ephemeral, id)
		c.ephemeral = slices.Delete(c.ephemeral, i, i+1)
	} else if i, found := slices.BinarySearch(c.ids, id); found {
		c.ids = slices.Delete(c.ids, i, i+1)
	}
}

func (c *msgCache) clearEphemeral() {
	for _, id := range c.ephemeral {
		delete(c.byID, id)
	}
	c.ephemeral = nil
}

func (c *msgCache) trim(limit int) {
	if over := len(c.ids) - limit; over > 0 {
		for _, id := range c.ids[:over] {
			delete(c.byID, id)
		}
		c.ids = slices.Delete(c.ids, 0, over)
	}
}

func (s *State) pruneHistory() {
	for id, cache := range s.messages {
		if !s.canReadHistory(id) {
			delete(s.messages, id)
		} else if s.downloadsHidden(id) {
			cache.downloadRev++
		}
	}
}

func (s *State) messageCache(id snowflake.ID) *msgCache {
	c := s.messages[id]
	if c == nil {
		c = &msgCache{byID: map[snowflake.ID]types.Message{}}
		s.messages[id] = c
	}
	return c
}

func (s *State) historyGuard(id snowflake.ID) func() bool {
	seq, cache := s.readySeq, s.messageCache(id)
	return func() bool {
		return seq == s.readySeq && cache == s.messages[id] && s.canReadHistory(id)
	}
}

func (s *State) downloadsHidden(id snowflake.ID) bool {
	ch := s.channels[id]
	return s.channelDownloadsHidden(&ch)
}

func (s *State) channelDownloadsHidden(ch *types.Channel) bool {
	flags := ch.Flags
	if ch.IsThread() && ch.ParentID != nil {
		flags |= s.channels[*ch.ParentID].Flags
	}
	return flags&types.ChannelFlagHideMediaDownloadOptions != 0 || ch.IsMessageRequest && s.restrictedRequest(ch.ID)
}

func (s *State) BeginAttachment(accountID, channelID, messageID, attachmentID snowflake.ID) (types.Attachment, func() error, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.me.ID != accountID || !s.canReadHistory(channelID) || s.downloadsHidden(channelID) {
		return types.Attachment{}, nil, context.Canceled
	}
	valid := s.historyGuard(channelID)
	cache := s.messages[channelID]
	rev := cache.downloadRev
	lookup := func() (*types.Attachment, bool) {
		m, cached := cache.byID[messageID]
		for i := range m.Attachments {
			if m.Attachments[i].ID == attachmentID {
				return &m.Attachments[i], true
			}
		}
		return nil, cached
	}
	a, cached := lookup()
	var file types.Attachment
	if cached {
		if a == nil {
			return file, nil, fmt.Errorf("attachment %s not found on message", attachmentID)
		}
		file = types.Attachment{ID: a.ID, URL: a.URL, Filename: a.Filename, Size: a.Size}
	}
	check := func() error {
		s.mu.RLock()
		defer s.mu.RUnlock()
		if !valid() || cache.downloadRev != rev || s.me.ID != accountID || s.downloadsHidden(channelID) {
			return context.Canceled
		}
		if current, ok := lookup(); (cached || ok) && current == nil {
			return context.Canceled
		}
		return nil
	}
	return file, check, nil
}

func (s *State) BeginHistory(id snowflake.ID) (func(json.RawMessage) error, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, known := s.channels[id]; !known {
		return nil, nil
	}
	if !s.canReadHistory(id) {
		return nil, context.Canceled
	}
	valid := s.historyGuard(id)
	return func(page json.RawMessage) error {
		s.mu.Lock()
		defer s.mu.Unlock()
		if !valid() {
			return context.Canceled
		}
		return s.putMessages(id, page)
	}, nil
}

func (s *State) PutMessages(channelID snowflake.ID, msgs json.RawMessage) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.putMessages(channelID, msgs)
}

func (s *State) putMessages(channelID snowflake.ID, msgs json.RawMessage) error {
	var list []json.RawMessage
	if err := json.Unmarshal(msgs, &list); err != nil {
		return fmt.Errorf("put messages: %w", err)
	}
	for _, m := range list {
		o, err := parseObj(m)
		if err != nil {
			return fmt.Errorf("put messages: %w", err)
		}
		if o.has("channel_id") && o.id("channel_id") != channelID {
			return fmt.Errorf("put messages: message outside channel %s", channelID)
		}
		if !o.has("channel_id") {
			if err := o.set("channel_id", channelID); err != nil {
				return err
			}
			m = o.raw()
		}
		if err := s.cacheMessage(m); err != nil {
			return fmt.Errorf("put messages: %w", err)
		}
	}
	return nil
}

func (s *State) cacheMessage(raw json.RawMessage) error {
	m, err := types.Decode[types.Message](raw)
	if err != nil {
		return fmt.Errorf("message: %w", err)
	}
	if m.Flags&types.MessageFlagEphemeral == 0 {
		if err := s.cacheMessageAuthors(m); err != nil {
			return err
		}
	}
	s.messageCache(m.ChannelID).put(m, s.msgLimit)
	return nil
}

func (s *State) cacheMessageAuthors(m types.Message) error {
	gid := m.GuildID
	if gid == 0 {
		gid = s.channels[m.ChannelID].GuildID
	}
	if m.Author != nil && m.WebhookID == nil {
		if _, err := s.upsertUser(m.Author.Raw); err != nil {
			return err
		}
		if m.Member != nil && gid != 0 && m.Author.ID != s.me.ID {
			if err := s.putMember(gid, m.Member.Raw, m.Author.Raw, true); err != nil {
				return err
			}
		}
	}
	for _, u := range m.Mentions {
		mo, err := parseObj(u.Raw)
		if err != nil {
			return err
		}
		member := mo["member"]
		delete(mo, "member")
		if _, err := s.upsertUser(mo.raw()); err != nil {
			return err
		}
		if !isNull(member) && gid != 0 && u.ID != s.me.ID {
			if err := s.putMember(gid, member, mo.raw(), true); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *State) onMessageCreate(data json.RawMessage) error {
	m, err := types.Decode[types.Message](data)
	if err != nil {
		return err
	}
	if m.Author == nil {
		return nil
	}
	view, history := s.messageAccess(m.ChannelID)
	if !view {
		return nil
	}
	ephemeral := m.Flags&types.MessageFlagEphemeral != 0
	if !ephemeral {
		if err := s.cacheMessageAuthors(m); err != nil {
			return err
		}
	}
	if history {
		s.messageCache(m.ChannelID).put(m, s.msgLimit)
	}
	if ephemeral {
		return nil
	}
	ch := s.channels[m.ChannelID]
	if ch.LastMessageID == nil || *ch.LastMessageID < m.ID {
		if err := s.patchChannel(m.ChannelID, map[string]any{"last_message_id": m.ID}); err != nil {
			return err
		}
	}
	if t := s.typing[m.ChannelID]; t != nil {
		delete(t, m.Author.ID)
	}
	return s.noteIncomingMessage(&m, &ch)
}

func (s *State) onMessageUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	c := s.messages[o.id("channel_id")]
	if c == nil {
		return nil
	}
	old, ok := c.byID[o.id("id")]
	if !ok {
		return nil
	}
	merged, err := types.MergeRaw(old.Raw, data)
	if err != nil {
		return err
	}
	return s.cacheMessage(merged)
}

func (s *State) onMessageDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	if c := s.messages[o.id("channel_id")]; c != nil {
		c.remove(o.id("id"))
	}
	return nil
}

func (s *State) onMessageDeleteBulk(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	c := s.messages[o.id("channel_id")]
	if c == nil {
		return nil
	}
	ids, err := o.list("ids")
	if err != nil {
		return err
	}
	for _, id := range idList(ids) {
		c.remove(id)
	}
	return nil
}

func (s *State) editMessage(channelID, messageID snowflake.ID, edit func(m types.Message, o obj) error) error {
	c := s.messages[channelID]
	if c == nil {
		return nil
	}
	m, ok := c.byID[messageID]
	if !ok {
		return nil
	}
	o, err := parseObj(m.Raw)
	if err != nil {
		return err
	}
	if err := edit(m, o); err != nil {
		return err
	}
	nm, err := types.Decode[types.Message](o.raw())
	if err != nil {
		return err
	}
	c.byID[messageID] = nm
	return nil
}
