package voice

import (
	"context"
	"errors"
	"math/rand/v2"
	"net"
	"sync"
	"time"

	"github.com/disgoorg/godave"
)

type message struct {
	data   []byte
	binary bool
	err    error
}

func readControl(ctx context.Context, ws socket, messages chan<- message) {
	for {
		data, binary, err := ws.ReadMessage()
		select {
		case messages <- message{data, binary, err}:
			if err != nil {
				return
			}
		case <-ctx.Done():
			return
		}
	}
}

func readPackets(ctx context.Context, udp net.Conn, packets chan<- []byte) {
	var buffers [2][2048]byte
	for i := 0; ; i ^= 1 {
		buf := buffers[i][:]
		n, err := udp.Read(buf)
		if err != nil {
			close(packets)
			return
		}
		select {
		case packets <- buf[:n]:
		case <-ctx.Done():
			return
		}
	}
}

func (c *control) sendMedia(ctx context.Context, clockTick bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	c.syncMedia(ctx)
	if clockTick && c.link.encodesAudio() {
		if err := c.tick(); err != nil {
			return err
		}
	}
	return c.videoTick()
}

func (c *control) configureMedia(auth Credentials) {
	c.self = godave.UserID(auth.UserID.String())
	role := callMedia
	switch {
	case auth.Publishing:
		role = publishScreen
		c.video.profile = auth.ScreenProfile
	case auth.StreamOwner != 0:
		role = watchStream
		c.streamOwner = godave.UserID(auth.StreamOwner.String())
	}
	if role != publishScreen {
		c.users = make(map[uint32]godave.UserID)
	}
	c.link.mu.Lock()
	c.link.role, c.link.video.quality = role, 100
	c.link.guildCall = role == callMedia && auth.ServerID != auth.ChannelID
	c.link.screenAudio = auth.Publishing && auth.ScreenAudio
	if role == publishScreen {
		c.link.video.profile, c.link.video.wake = auth.ScreenProfile, make(chan struct{}, 1)
	}
	c.link.mu.Unlock()
	if c.link.encodesAudio() {
		c.timestamp = rand.Uint32()
	}
}

func (c *control) close() {
	c.link.setPhase("", "")
	if c.beat != nil {
		c.beat.Stop()
	}
	if c.udp != nil {
		c.udp.Close()
	}
}

func (l *Link) run(parent context.Context, ws socket, auth Credentials, dial mediaDialer) error {
	ctx, cancel := context.WithCancel(parent)
	c := control{socket: ws, link: l, stage: auth.Stage, sequence: -1}
	c.configureMedia(auth)
	if l.guildCall && !c.stage {
		l.drawings.init(ctx, auth)
		defer l.drawings.shutdown()
	}
	if !c.stage {
		c.initKeys(auth)
		defer c.keys.Close()
	}
	var wg sync.WaitGroup
	context.AfterFunc(ctx, func() { ws.Abort() })
	defer func() {
		cancel()
		c.close()
		wg.Wait()
	}()
	if err := c.identify(auth); err != nil {
		return err
	}
	messages := make(chan message)
	wg.Go(func() { readControl(ctx, ws, messages) })
	return c.loop(ctx, dial, messages, &wg)
}

func (c *control) loop(ctx context.Context, dial mediaDialer, messages <-chan message, wg *sync.WaitGroup) error {
	l := c.link
	var packets chan []byte
	var heartbeat, clock, ping <-chan time.Time
	deadline := time.NewTimer(15 * time.Second)
	defer deadline.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return errors.New("voice handshake timed out")
		case msg := <-messages:
			if err := c.handle(ctx, msg, dial); err != nil {
				return err
			}
			if c.beat != nil {
				heartbeat = c.beat.C
			}
			if c.cipher != nil && packets == nil {
				deadline.Stop()
				packets = make(chan []byte)
				wg.Go(func() { readPackets(ctx, c.udp, packets) })
				clock, ping = time.Tick(20*time.Millisecond), time.Tick(pingInterval)
			}
			if c.cipher != nil {
				c.syncMedia(ctx)
			}
		case packet, ok := <-packets:
			if !ok {
				return errors.New("voice media closed")
			}
			c.listen(packet)
		case <-heartbeat:
			if c.awaiting {
				return errors.New("voice heartbeat timed out")
			}
			if err := c.heartbeat(); err != nil {
				return err
			}
		case <-clock:
			if err := c.sendMedia(ctx, true); err != nil {
				return err
			}
		case <-l.drawings.wake:
			if err := c.requestDrawing(); err != nil {
				return err
			}
		case <-l.video.wake:
			if err := c.sendMedia(ctx, false); err != nil {
				return err
			}
		case <-ping:
			if err := c.pingUDP(); err != nil {
				return err
			}
		}
	}
}
