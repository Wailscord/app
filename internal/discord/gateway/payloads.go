package gateway

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"slices"
	"unicode/utf16"

	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/sdk/snowflake"
)

const subscriptionChunkLimit = 15360

const memberChunkSize = 100

func clientState() etf.Object {
	return etf.Object{{Key: "guild_versions", Value: etf.Object{}}}
}

func (c *Conn) identifyProperties() any {
	if c.opts.PropertiesFunc != nil {
		if p := c.opts.PropertiesFunc(); p != nil {
			return p
		}
	}
	if c.opts.Properties != nil {
		return c.opts.Properties
	}
	return etf.Object{}
}

func (c *Conn) identifyPayload() etf.Object {
	return etf.Object{
		{Key: "token", Value: c.opts.Token},
		{Key: "capabilities", Value: c.capabilities()},
		{Key: "properties", Value: c.identifyProperties()},
		{Key: "presence", Value: c.presence},
		{Key: "compress", Value: false},
		{Key: "client_state", Value: clientState()},
		{Key: "qos_token", Value: c.qosTokenPayload()},
	}
}

func (c *Conn) capabilities() int {
	if c.opts.Mobile {
		return MobileCapabilities
	}
	return Capabilities
}

func (c *Conn) fastConnectPayload() etf.Object {
	if c.opts.Mobile {
		return etf.Object{
			{Key: "token", Value: c.opts.Token},
			{Key: "properties", Value: c.opts.FastConnectProperties},
			{Key: "capabilities", Value: MobileCapabilities},
			{Key: "client_state", Value: clientState()},
			{Key: "qos_token", Value: c.qosTokenPayload()},
		}
	}
	return etf.Object{
		{Key: "token", Value: c.opts.Token},
		{Key: "capabilities", Value: c.capabilities()},
		{Key: "properties", Value: c.opts.FastConnectProperties},
		{Key: "client_state", Value: clientState()},
	}
}

func (c *Conn) qosTokenPayload() string {
	active := false
	switch {
	case c.qosNext != nil:
		active = c.qosNext.Active
	case c.qosCur != nil:
		active = c.qosCur.Active
	}
	pb := []byte{0x0a, 0}
	if active {
		pb = append(pb[:1], 2, 0x08, 0x01)
	}
	if derived, ok := reencodeDerivedQoS(c.qosToken); ok {
		pb = append(pb, 0x12)
		pb = binary.AppendUvarint(pb, uint64(len(derived)))
		pb = append(pb, derived...)
	}
	return base64.StdEncoding.EncodeToString(pb)
}

func reencodeDerivedQoS(token string) ([]byte, bool) {
	if token == "" {
		return nil, false
	}
	b, ok := decodeLenientBase64(token)
	if !ok {
		return nil, false
	}
	var claims, signature, unknown []byte
	var keyID uint32
	for len(b) > 0 {
		tag, n := binary.Uvarint(b)
		if n <= 0 {
			return nil, false
		}
		start := b[:n]
		b = b[n:]
		field, wire := tag>>3, tag&7
		size, ok := protoFieldSize(b, wire)
		if !ok {
			return nil, false
		}
		data := b[:size]
		b = b[size:]
		switch {
		case field == 1 && wire == 2:
			claims = lengthDelimited(data)
		case field == 2 && wire == 2:
			signature = lengthDelimited(data)
		case field == 3 && wire == 0:
			v, _ := binary.Uvarint(data)
			keyID = uint32(v)
		case field >= 1 && field <= 3:
			return nil, false
		default:
			unknown = append(unknown, start...)
			unknown = append(unknown, data...)
		}
	}
	var out []byte
	if len(claims) > 0 {
		out = append(out, 0x0a)
		out = binary.AppendUvarint(out, uint64(len(claims)))
		out = append(out, claims...)
	}
	if len(signature) > 0 {
		out = append(out, 0x12)
		out = binary.AppendUvarint(out, uint64(len(signature)))
		out = append(out, signature...)
	}
	if keyID != 0 {
		out = append(out, 0x18)
		out = binary.AppendUvarint(out, uint64(keyID))
	}
	return append(out, unknown...), true
}

func lengthDelimited(data []byte) []byte {
	_, n := binary.Uvarint(data)
	return data[n:]
}

func protoFieldSize(b []byte, wire uint64) (int, bool) {
	switch wire {
	case 0:
		_, n := binary.Uvarint(b)
		return n, n > 0
	case 1:
		return 8, len(b) >= 8
	case 2:
		l, n := binary.Uvarint(b)
		if n <= 0 || l > uint64(len(b)-n) {
			return 0, false
		}
		return n + int(l), true
	case 5:
		return 4, len(b) >= 4
	}
	return 0, false
}

func decodeLenientBase64(s string) ([]byte, bool) {
	out := make([]byte, 0, len(s)*3/4)
	var state, prev byte
	for i := range len(s) {
		var v byte
		switch c := s[i]; {
		case c >= 'A' && c <= 'Z':
			v = c - 'A'
		case c >= 'a' && c <= 'z':
			v = c - 'a' + 26
		case c >= '0' && c <= '9':
			v = c - '0' + 52
		case c == '+' || c == '-':
			v = 62
		case c == '/' || c == '_':
			v = 63
		case c == '=':
			state = 0
			continue
		case c == '\n' || c == '\r' || c == '\t' || c == ' ':
			continue
		default:
			return nil, false
		}
		switch state {
		case 0:
			prev, state = v, 1
		case 1:
			out = append(out, prev<<2|(v&48)>>4)
			prev, state = v, 2
		case 2:
			out = append(out, (prev&15)<<4|(v&60)>>2)
			prev, state = v, 3
		case 3:
			out = append(out, (prev&3)<<6|v)
			state = 0
		}
	}
	return out, state != 1
}

func sortedUnion(a, b []string) []string {
	out := make([]string, 0, len(a)+len(b))
	for _, s := range slices.Concat(a, b) {
		if !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	slices.SortFunc(out, compareUTF16)
	return out
}

func compareUTF16(a, b string) int {
	return slices.Compare(utf16.Encode([]rune(a)), utf16.Encode([]rune(b)))
}

func stringList(s []string) []any {
	out := make([]any, len(s))
	for i, v := range s {
		out[i] = v
	}
	return out
}

func idList(ids []snowflake.ID) []any {
	out := make([]any, len(ids))
	for i, id := range ids {
		out[i] = id.String()
	}
	return out
}

func nullableID(id snowflake.ID) any {
	if id.IsZero() {
		return nil
	}
	return id.String()
}

type Presence struct {
	Status     string
	Since      int64
	Activities json.RawMessage
	AFK        bool
}

func (p Presence) object() etf.Object {
	activities := any([]any{})
	if p.Activities != nil {
		activities = p.Activities
	}
	return etf.Object{
		{Key: "status", Value: p.Status},
		{Key: "since", Value: p.Since},
		{Key: "activities", Value: activities},
		{Key: "afk", Value: p.AFK},
	}
}

func (c *Conn) UpdatePresence(ctx context.Context, p Presence) error {
	o := p.object()
	js, err := etf.AppendJSON(nil, o)
	if err != nil {
		return err
	}
	c.mu.Lock()
	c.presence = js
	c.mu.Unlock()
	return c.Send(ctx, OpPresenceUpdate, o)
}

type VideoTrack struct {
	Type    string
	RID     string
	Quality int
}

type VoiceState struct {
	GuildID          snowflake.ID
	ChannelID        snowflake.ID
	SelfMute         bool
	SelfDeaf         bool
	SelfVideo        bool
	Flags            int
	PreferredRegions []string
	Tracks           []VideoTrack
}

func (c *Conn) UpdateVoiceState(ctx context.Context, v VoiceState) error {
	o := etf.Object{
		{Key: "guild_id", Value: nullableID(v.GuildID)},
		{Key: "channel_id", Value: nullableID(v.ChannelID)},
		{Key: "self_mute", Value: v.SelfMute},
		{Key: "self_deaf", Value: v.SelfDeaf},
		{Key: "self_video", Value: v.SelfVideo},
		{Key: "flags", Value: v.Flags},
	}
	if !v.ChannelID.IsZero() && v.PreferredRegions != nil {
		var preferred any
		if len(v.PreferredRegions) > 0 {
			preferred = v.PreferredRegions[0]
		}
		o = append(o, etf.Member{Key: "preferred_region", Value: preferred}, etf.Member{Key: "preferred_regions", Value: stringList(v.PreferredRegions)})
	}
	if v.Tracks != nil {
		tracks := make([]any, len(v.Tracks))
		for i, t := range v.Tracks {
			tracks[i] = etf.Object{{Key: "type", Value: t.Type}, {Key: "rid", Value: t.RID}, {Key: "quality", Value: t.Quality}}
		}
		o = append(o, etf.Member{Key: "tracks", Value: tracks})
	}
	return c.Send(ctx, OpVoiceStateUpdate, o)
}

func (c *Conn) VoiceServerPing(ctx context.Context) error {
	return c.Send(ctx, OpVoiceServerPing, nil)
}

type GuildMembersRequest struct {
	GuildIDs  []snowflake.ID
	UserIDs   []snowflake.ID
	Query     string
	Limit     int
	Presences bool
	Nonce     string
}

func (c *Conn) RequestGuildMembers(ctx context.Context, r GuildMembersRequest) error {
	if r.UserIDs == nil {
		return c.Send(ctx, OpRequestGuildMembers, etf.Object{
			{Key: "guild_id", Value: idList(r.GuildIDs)},
			{Key: "query", Value: r.Query},
			{Key: "limit", Value: r.Limit},
			{Key: "user_ids", Value: etf.Undefined},
			{Key: "presences", Value: r.Presences},
			{Key: "nonce", Value: etf.Undefined},
		})
	}
	var nonce any = etf.Undefined
	if r.Nonce != "" {
		nonce = r.Nonce
	}
	for chunk := range slices.Chunk(r.UserIDs, memberChunkSize) {
		err := c.Send(ctx, OpRequestGuildMembers, etf.Object{
			{Key: "guild_id", Value: idList(r.GuildIDs)},
			{Key: "query", Value: etf.Undefined},
			{Key: "limit", Value: etf.Undefined},
			{Key: "user_ids", Value: idList(chunk)},
			{Key: "presences", Value: r.Presences},
			{Key: "nonce", Value: nonce},
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (c *Conn) SearchRecentMembers(ctx context.Context, guildID snowflake.ID, query string, continuationToken *string) error {
	var token any
	if continuationToken != nil {
		token = *continuationToken
	}
	return c.Send(ctx, OpSearchRecentMembers, etf.Object{
		{Key: "guild_id", Value: guildID.String()},
		{Key: "query", Value: query},
		{Key: "continuation_token", Value: token},
	})
}

func (c *Conn) UpdateGuildSubscriptions(ctx context.Context, subs etf.Object) error {
	var batch etf.Object
	size := 0
	for _, m := range subs {
		js, err := etf.AppendJSON(nil, []any{m.Key, m.Value})
		if err != nil {
			return err
		}
		n := utf16Len(js)
		if size+n > subscriptionChunkLimit {
			if err := c.Send(ctx, OpGuildSubscriptionsBulk, etf.Object{{Key: "subscriptions", Value: batch}}); err != nil {
				return err
			}
			batch, size = nil, 0
		}
		batch = append(batch, m)
		size += n
	}
	if size > 0 {
		return c.Send(ctx, OpGuildSubscriptionsBulk, etf.Object{{Key: "subscriptions", Value: batch}})
	}
	return nil
}

func utf16Len(b []byte) int {
	n := 0
	for _, r := range string(b) {
		n++
		if r > 0xffff {
			n++
		}
	}
	return n
}

func (c *Conn) RequestLastMessages(ctx context.Context, guildID snowflake.ID, channelIDs []snowflake.ID) error {
	return c.Send(ctx, OpRequestLastMessages, etf.Object{
		{Key: "guild_id", Value: guildID.String()},
		{Key: "channel_ids", Value: idList(channelIDs)},
	})
}

var ChannelInfoFields = []string{"status", "voice_start_time"}

func (c *Conn) RequestChannelInfo(ctx context.Context, guildID snowflake.ID, fields []string) error {
	return c.Send(ctx, OpRequestChannelInfo, etf.Object{
		{Key: "guild_id", Value: guildID.String()},
		{Key: "fields", Value: stringList(fields)},
	})
}

type ForumThread struct {
	ThreadID     snowflake.ID
	AckMessageID snowflake.ID
}

func (c *Conn) RequestForumUnreads(ctx context.Context, guildID, channelID snowflake.ID, threads []ForumThread) error {
	list := make([]any, len(threads))
	for i, t := range threads {
		list[i] = etf.Object{{Key: "thread_id", Value: t.ThreadID.String()}, {Key: "ack_message_id", Value: nullableID(t.AckMessageID)}}
	}
	return c.Send(ctx, OpRequestForumUnreads, etf.Object{
		{Key: "guild_id", Value: guildID.String()},
		{Key: "channel_id", Value: channelID.String()},
		{Key: "threads", Value: list},
	})
}

func (c *Conn) RequestChannelMemberCount(ctx context.Context, guildID, channelID snowflake.ID) error {
	return c.Send(ctx, OpRequestChannelMemberCount, etf.Object{
		{Key: "guild_id", Value: guildID.String()},
		{Key: "channel_id", Value: channelID.String()},
	})
}

func (c *Conn) RequestSoundboardSounds(ctx context.Context, guildIDs []snowflake.ID) error {
	return c.Send(ctx, OpRequestSoundboardSounds, etf.Object{{Key: "guild_ids", Value: idList(guildIDs)}})
}

func (c *Conn) CallConnect(ctx context.Context, channelID snowflake.ID) error {
	return c.Send(ctx, OpCallConnect, etf.Object{{Key: "channel_id", Value: channelID.String()}})
}

func (c *Conn) UpdateTimeSpentSessionID(ctx context.Context, initializationTimestamp int64, sessionID, clientLaunchID string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.state != stEstablished {
		return ErrNotConnected
	}
	err := c.sendLocked(OpUpdateTimeSpentSessionID, etf.Object{
		{Key: "initialization_timestamp", Value: initializationTimestamp},
		{Key: "session_id", Value: sessionID},
		{Key: "client_launch_id", Value: clientLaunchID},
	})
	if err != nil {
		return err
	}
	c.sendHeartbeatLocked()
	return nil
}
