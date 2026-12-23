package voice

import (
	"context"
	"crypto/ecdsa"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"
	"uuid"

	"github.com/disgoorg/godave"
	dave "github.com/thomas-vilte/dave-go/session"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

type Credentials struct {
	ServerID      snowflake.ID      `json:"server_id"`
	ChannelID     snowflake.ID      `json:"channel_id"`
	UserID        snowflake.ID      `json:"user_id"`
	SessionID     string            `json:"session_id"`
	Token         string            `json:"token"`
	Stage         bool              `json:"-"`
	StreamOwner   snowflake.ID      `json:"-"`
	Publishing    bool              `json:"-"`
	ScreenProfile ScreenProfile     `json:"-"`
	ScreenAudio   bool              `json:"-"`
	SigningKey    *ecdsa.PrivateKey `json:"-"`
}

type socket interface {
	ReadMessage() ([]byte, bool, error)
	WriteMessage([]byte, bool) error
	Abort() error
}

type control struct {
	socket
	link           *Link
	stage          bool
	self           godave.UserID
	streamOwner    godave.UserID
	keys           *dave.Session
	signingKey     *ecdsa.PrivateKey
	users          map[uint32]godave.UserID
	priority       map[uint32]bool
	video          videoControl
	udp            net.Conn
	mediaAddress   netip.AddrPort
	grant          *drawingAttempt
	mode           string
	ssrc           uint32
	cipher         *transport
	beat           *time.Ticker
	awaiting       bool
	sequence       int
	speaking       int
	tail           int
	timestamp      uint32
	probes         probes
	epoch          uint64
	hasEpoch       bool
	peers          map[godave.UserID]struct{}
	described      time.Time
	alone          bool
	scratch        [maxOpus + 64]byte
	externalSender []byte
	channel        godave.ChannelID
}

var errProtocol = errors.New("invalid voice server message")

var ErrNoRoute = errors.New("voice media server unreachable")

var ErrRejected = errors.New("voice session rejected")

const (
	StepAuthenticating = "authenticating"
	StepMedia          = "media"
)

var ErrStreamCodec = errors.New("unsupported stream codec")

var endpointPath = regexp.MustCompile(`^(/[A-Za-z0-9_-]+)*$`)

func endpointURL(endpoint string) (string, error) {
	u, err := url.Parse("wss://" + endpoint)
	if err != nil || u.User != nil || strings.ContainsAny(endpoint, "\\?#@%") || u.Host+u.Path != endpoint ||
		!strings.HasSuffix(u.Hostname(), ".discord.media") || strings.HasSuffix(u.Host, ":") || !endpointPath.MatchString(u.Path) {
		return "", fmt.Errorf("invalid voice endpoint %q", endpoint)
	}
	switch u.Port() {
	case "443":
		u.Host = u.Hostname()
	case "80":
		u.Host, u.Path = u.Hostname(), ""
	}
	u.Path += "/"
	u.RawQuery = "v=9"
	return u.String(), nil
}

func (l *Link) Run(ctx context.Context, client *httpx.Client, endpoint string, auth Credentials) error {
	target, err := endpointURL(endpoint)
	if err != nil {
		return err
	}
	dialCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	ws, err := client.DialWebSocket(dialCtx, target)
	if err != nil {
		return errors.New("voice gateway unavailable")
	}
	l.setStep(StepAuthenticating)
	return l.run(ctx, ws, auth, dialMedia)
}

func dialMedia(ctx context.Context, ip netip.Addr, port uint16) (net.Conn, error) {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.Zone() != "" || port == 0 {
		return nil, errors.New("invalid voice media endpoint")
	}
	return (&net.Dialer{}).DialContext(ctx, "udp", netip.AddrPortFrom(ip, port).String())
}

func (c *control) send(op int, data any) error {
	b, err := json.Marshal(struct {
		Op   int `json:"op"`
		Data any `json:"d"`
	}{op, data})
	if err != nil {
		return err
	}
	return c.WriteMessage(b, false)
}

func (c *control) daveVersion() uint16 {
	if c.stage {
		return 0
	}
	return 1
}

func (c *control) identify(auth Credentials) error {
	if auth.Publishing && auth.StreamOwner != 0 {
		return errors.New("cannot publish and watch on one stream link")
	}
	if auth.Publishing && !auth.ScreenProfile.Valid() {
		return errors.New("invalid screen profile")
	}
	if auth.ScreenAudio && !auth.Publishing {
		return errors.New("screen audio requires a publisher")
	}
	kind := "video"
	if c.link.role != callMedia {
		kind = "screen"
	}
	streams := []map[string]any{{"type": kind, "rid": "100", "quality": 100}}
	return c.send(0, struct {
		Credentials
		Version uint16           `json:"max_dave_protocol_version"`
		Video   bool             `json:"video"`
		Streams []map[string]any `json:"streams"`
	}{auth, c.daveVersion(), true, streams})
}

type mediaDialer func(context.Context, netip.Addr, uint16) (net.Conn, error)

func (c *control) selectUDP(ctx context.Context, data json.RawMessage, dial mediaDialer) error {
	var ready struct {
		IP      netip.Addr    `json:"ip"`
		Port    uint16        `json:"port"`
		SSRC    uint32        `json:"ssrc"`
		Modes   []string      `json:"modes"`
		Streams []videoStream `json:"streams"`
	}
	if c.udp != nil || c.beat == nil || json.Unmarshal(data, &ready) != nil || ready.SSRC == 0 {
		return errProtocol
	}
	mode, err := chooseMode(ready.Modes)
	if err != nil {
		return err
	}
	c.link.setStep(StepMedia)
	c.mode, c.ssrc = mode, ready.SSRC
	codecs := c.codecs(ready.Streams)
	if c.link.role == publishScreen && c.video.local.SSRC == 0 {
		return ErrStreamCodec
	}
	if err := c.send(16, struct{}{}); err != nil {
		return err
	}
	c.udp, err = dial(ctx, ready.IP, ready.Port)
	if err != nil {
		return errors.Join(ErrNoRoute, err)
	}
	c.link.attachMedia(c.udp)
	c.mediaAddress = netip.AddrPortFrom(ready.IP.Unmap(), ready.Port)
	address, port, err := discover(ctx, c.udp, ready.SSRC)
	if err != nil {
		return errors.Join(ErrNoRoute, err)
	}
	if !c.stage && c.link.encodesAudio() {
		c.keys.AssignSsrcToCodec(c.ssrc, godave.CodecOpus)
	}
	return c.send(1, map[string]any{
		"protocol": "udp", "data": map[string]any{"address": address, "port": port, "mode": mode},
		"address": address, "port": port, "mode": mode, "rtc_connection_id": uuid.NewV4().String(),
		"codecs":      codecs,
		"experiments": []string{},
	})
}

func (c *control) describe(data json.RawMessage) error {
	var d struct {
		Mode           string `json:"mode"`
		Codec          string `json:"audio_codec"`
		Video          string `json:"video_codec"`
		MediaSessionID string `json:"media_session_id"`
		Key            []byte `json:"secret_key"`
		Version        uint16 `json:"dave_protocol_version"`
	}
	if c.udp == nil || c.cipher != nil || json.Unmarshal(data, &d) != nil || d.Mode != c.mode ||
		d.Version != c.daveVersion() {
		return errProtocol
	}
	defer clear(d.Key)
	if c.link.screenAudio && d.Codec == "" {
		return ErrStreamCodec
	}
	if err := c.selectMedia(d.Codec, &d.Video, &d.MediaSessionID); err != nil {
		return err
	}
	cipher, err := newTransport(c.mode, d.Key, c.ssrc)
	if err != nil {
		return err
	}
	c.cipher = cipher
	if c.link.role != watchStream {
		if err := c.announceVideo(c.link.role == publishScreen, false); err != nil {
			return err
		}
	}
	if c.stage {
		c.link.setPhase("connected", "")
		return nil
	}
	c.link.setPhase("securing", "")
	c.described = time.Now()
	c.keys.OnSelectProtocolAck(d.Version)
	if c.externalSender != nil {
		c.keys.OnDaveMLSExternalSenderPackage(c.externalSender)
		c.externalSender = nil
	}
	return nil
}

func (c *control) heartbeat() error {
	c.awaiting = true
	return c.send(3, map[string]any{"t": time.Now().UnixMilli(), "seq_ack": c.sequence})
}

func (c *control) handle(ctx context.Context, msg message, dial mediaDialer) error {
	if msg.err != nil {
		if closed, ok := errors.AsType[interface {
			error
			CloseCode() int
		}](msg.err); ok {
			switch closed.CloseCode() {
			case 4004, 4006, 4011, 4015:
				return ErrRejected
			}
		}
		return errors.New("voice gateway closed")
	}
	if msg.binary {
		return c.binary(msg.data)
	}
	var packet struct {
		Op   *int            `json:"op"`
		Seq  *uint16         `json:"seq"`
		Data json.RawMessage `json:"d"`
	}
	if json.Unmarshal(msg.data, &packet) != nil || packet.Op == nil {
		return errProtocol
	}
	if packet.Seq != nil {
		c.sequence = int(*packet.Seq)
	}
	op, data := *packet.Op, packet.Data
	switch op {
	case 8:
		var hello struct {
			Interval float64 `json:"heartbeat_interval"`
		}
		if c.beat != nil || json.Unmarshal(data, &hello) != nil || hello.Interval < 100 || hello.Interval > 120000 {
			return errProtocol
		}
		c.beat = time.NewTicker(time.Duration(hello.Interval * float64(time.Millisecond)))
	case 2:
		return c.selectUDP(ctx, data, dial)
	case 3:
		return c.heartbeat()
	case 4:
		return c.describe(data)
	case 6:
		c.awaiting = false
	case 5, 11, 12, 13:
		return c.participants(op, data)
	case 14, 15:
		return c.updateVideo(op, data)
	case 18:
		if c.stage || c.link.role != callMedia {
			return nil
		}
		var d struct {
			User  godave.UserID `json:"user_id"`
			Flags *uint32       `json:"flags"`
		}
		if json.Unmarshal(data, &d) == nil && d.Flags != nil && d.User != "" && d.User != c.self {
			const clipsEnabled = 1 << 0
			c.link.setClips(string(d.User), *d.Flags&clipsEnabled != 0)
			c.link.drawings.permission(string(d.User), *d.Flags&AllowStreamDrawing != 0)
		}
	case 35:
		if grant := c.grant; grant != nil {
			c.grant = nil
			c.link.drawings.ack(grant, c.mediaAddress, data)
		}
	case 21, 22, 24:
		return c.transition(op, data)
	}
	return nil
}

func (c *control) participants(op int, data json.RawMessage) error {
	if c.stage && op == 11 || c.link.role == publishScreen && (op == 5 || op == 12) {
		return nil
	}
	var d struct {
		User      godave.UserID   `json:"user_id"`
		Users     []godave.UserID `json:"user_ids"`
		SSRC      uint32          `json:"ssrc"`
		AudioSSRC uint32          `json:"audio_ssrc"`
		Speaking  json.RawMessage `json:"speaking"`
		Streams   []remoteStream  `json:"streams"`
	}
	if json.Unmarshal(data, &d) != nil {
		return errProtocol
	}
	if op == 11 {
		for _, user := range d.Users {
			c.keys.AddUser(user)
			if user != c.self {
				c.peers[user] = struct{}{}
			}
		}
		return nil
	}
	if d.User == "" {
		return errProtocol
	}
	if op == 13 && !c.stage {
		c.keys.RemoveUser(d.User)
		delete(c.peers, d.User)
	}
	if c.link.role == publishScreen {
		return nil
	}
	if c.streamOwner != "" {
		switch op {
		case 5:
			if d.User != c.streamOwner {
				c.streamParticipant(d.User, d.SSRC, nil)
			}
		case 12:
			c.streamParticipant(d.User, d.AudioSSRC, d.Streams)
		case 13:
			c.streamParticipant(d.User, 0, nil)
		}
		return nil
	}
	if op == 13 {
		c.link.setClips(string(d.User), false)
		c.link.drawings.permission(string(d.User), false)
		c.remoteVideo(d.User, 0, nil)
		for ssrc, user := range c.users {
			if user == d.User {
				delete(c.users, ssrc)
				delete(c.priority, ssrc)
			}
		}
		return nil
	}
	if op == 12 {
		c.remoteVideo(d.User, d.AudioSSRC, d.Streams)
		if d.AudioSSRC == 0 || c.users[d.AudioSSRC] == d.User {
			return nil
		}
		delete(c.priority, d.AudioSSRC)
		if c.stage {
			delete(c.users, d.AudioSSRC)
			return nil
		}
		c.users[d.AudioSSRC] = d.User
	} else if d.SSRC != 0 {
		c.bindSpeaker(d.User, d.SSRC, d.Speaking)
	}
	return nil
}

func (c *control) bindSpeaker(user godave.UserID, ssrc uint32, speaking json.RawMessage) {
	c.users[ssrc] = user
	const priority = speakingVoice | speakingPriority
	var flags uint32
	if !c.link.guildCall || user == c.self || ssrc == c.ssrc || json.Unmarshal(speaking, &flags) != nil || flags&priority != priority {
		delete(c.priority, ssrc)
		return
	}
	if c.priority == nil {
		c.priority = make(map[uint32]bool)
	}
	c.priority[ssrc] = true
}

func (c *control) transition(op int, data json.RawMessage) error {
	var d struct {
		ID      *uint16 `json:"transition_id"`
		Version uint16  `json:"protocol_version"`
		Epoch   int     `json:"epoch"`
	}
	if c.stage || c.cipher == nil || json.Unmarshal(data, &d) != nil || (op != 24 && d.ID == nil) || (op != 22 && d.Version != 1) {
		return errProtocol
	}
	switch op {
	case 21:
		if *d.ID == 0 {
			c.keys.SetChannelID(c.channel)
		}
		c.keys.OnDavePrepareTransition(*d.ID, d.Version)
	case 22:
		c.keys.OnDaveExecuteTransition(*d.ID)
	case 24:
		if d.Epoch < 1 {
			return errProtocol
		}
		c.keys.OnDavePrepareEpoch(d.Epoch, d.Version)
	}
	return nil
}

func (c *control) binary(data []byte) error {
	if c.stage || len(data) < 4 {
		return errProtocol
	}
	c.sequence = int(binary.BigEndian.Uint16(data))
	body := data[3:]
	if c.cipher == nil {
		if data[2] != 25 {
			return errProtocol
		}
		c.externalSender = body
		return nil
	}
	switch data[2] {
	case 25:
		c.keys.OnDaveMLSExternalSenderPackage(body)
	case 27:
		c.keys.SetChannelID(c.channel)
		c.keys.OnDaveMLSProposals(body)
	case 29, 30:
		if len(body) < 3 {
			return errProtocol
		}
		id := binary.BigEndian.Uint16(body)
		if data[2] == 29 {
			c.keys.OnDaveMLSPrepareCommitTransition(id, body[2:])
		} else {
			c.keys.OnDaveMLSWelcome(id, body[2:])
		}
	}
	return nil
}

func (c *control) SendMLSKeyPackage(data []byte) error {
	if c.signingKey != nil {
		if err := signPackage(c.keys, c.signingKey, data); err != nil {
			return err
		}
	}
	return c.WriteMessage(append([]byte{26}, data...), true)
}

func (c *control) SendMLSCommitWelcome(data []byte) error {
	return c.WriteMessage(append([]byte{28}, data...), true)
}

func (c *control) SendReadyForTransition(id uint16) error {
	return c.send(23, map[string]uint16{"transition_id": id})
}

func (c *control) SendInvalidCommitWelcome(id uint16) error {
	return c.send(31, map[string]uint16{"transition_id": id})
}

func (c *control) initKeys(auth Credentials) {
	c.keys = dave.New(c.self, c, dave.WithStrictEncrypt(), dave.WithLogger(slog.New(slog.DiscardHandler)))
	c.channel = godave.ChannelID(auth.ChannelID)
	c.peers = make(map[godave.UserID]struct{})
	c.signingKey = auth.SigningKey
}
