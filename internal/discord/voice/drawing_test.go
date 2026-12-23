package voice

import (
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/voice/drawing"
)

func TestDrawingLinkGrant(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := &peerGateway{writes: make(chan peerWrite, 2)}
		g.link.guildCall = true
		c := control{link: &g.link, socket: g, self: "1"}
		r := g.link.Drawings()
		r.init(t.Context(), Credentials{ServerID: 2, ChannelID: 3, UserID: 1})
		defer r.shutdown()
		key := drawing.Key{Guild: 2, Channel: 3, Owner: 4}
		valid := func() bool { return true }
		if s := r.Subscribe(key, valid); s != nil {
			t.Fatal("an absent peer flag granted permission")
		}
		reply := func(msg string) {
			t.Helper()
			if err := c.handle(t.Context(), message{data: []byte(msg)}, nil); err != nil {
				t.Fatal(err)
			}
		}
		reply(`{"op":35,"d":{}}`)
		reply(`{"op":18,"d":{"user_id":"4","flags":16}}`)
		wrong := key
		wrong.Channel++
		if r.Subscribe(wrong, valid) != nil {
			t.Fatal("other channel accepted")
		}
		s := r.Subscribe(key, valid)
		if s == nil || s.Exchange(&DrawingInput{}).Status != "connecting" {
			t.Fatal("no lease")
		}
		<-r.wake
		if err := c.requestDrawing(); err != nil {
			t.Fatal(err)
		}
		if sent := <-g.writes; sent.kind != "JSON" || string(sent.data) != `{"op":34,"d":{}}` {
			t.Fatalf("unexpected protocol request: %s", sent.data)
		}
		if err := c.requestDrawing(); err != nil || len(g.writes) != 0 {
			t.Fatal("duplicate credential request")
		}
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if s.Exchange(&DrawingInput{}).Status != "failed" {
			t.Fatal("missing grant was not timed out")
		}
		if s.Exchange(&DrawingInput{Retry: true}).Status != "connecting" {
			t.Fatal("explicit retry rejected")
		}
		reply(`{"op":35,"d":{}}`)
		if r.current.send != nil {
			t.Fatal("late grant consumed by another attempt")
		}
		reply(`{"op":18,"d":{"user_id":"4","flags":1}}`)
		if s.Exchange(&DrawingInput{}) != nil || r.current != nil {
			t.Fatal("host revocation left an active lease")
		}
	})
}

func TestDrawingLeases(t *testing.T) {
	r := &DrawingRelay{}
	r.init(t.Context(), Credentials{ServerID: 2, ChannelID: 3, UserID: 1})
	defer r.shutdown()
	local := drawing.Key{Guild: 2, Channel: 3, Owner: 1}
	other := drawing.Key{Guild: 2, Channel: 3, Owner: 4}
	r.permission("4", true)
	valid := true
	a := r.Subscribe(local, func() bool { return valid })
	b := r.Subscribe(other, func() bool { return true })
	a.Exchange(&DrawingInput{})
	<-r.wake
	link := r.request()
	link.timeout.Stop()
	link.connectedAt = time.Now()
	link.send = make(chan drawing.Outgoing, 32)
	first := a.Exchange(&DrawingInput{})
	second := b.Exchange(&DrawingInput{})
	if first.Epoch == second.Epoch || len(r.wake) != 0 {
		t.Fatal("one relay needs distinct subscriber generations")
	}
	p := drawing.Point{StrokeID: "1234567890abcdef", X: .5, Y: .3, Width: 720, Height: 480}
	points := []drawing.Point{p}
	b.Exchange(&DrawingInput{Epoch: first.Epoch, Points: points})
	a.Exchange(&DrawingInput{Epoch: first.Epoch, Points: []drawing.Point{{}}})
	if len(link.send) != 0 {
		t.Fatal("invalid or cross-stream ink was queued")
	}
	a.Exchange(&DrawingInput{Epoch: first.Epoch, Points: points})
	item := <-link.send
	if !item.Valid() || item.Key != local {
		t.Fatal("identity lost on valid local stroke")
	}
	valid = false
	if item.Valid() {
		t.Fatal("send survived a membership change")
	}
	r.receive(link, local, drawing.Event{SenderID: 1, Point: p})
	r.receive(link, other, drawing.Event{SenderID: 4, Point: p})
	if len(a.Exchange(&DrawingInput{}).Events) != 0 || len(b.Exchange(&DrawingInput{}).Events) != 1 || len(b.Exchange(&DrawingInput{}).Events) != 0 {
		t.Fatal("loopback, wrong stream or duplicate delivery")
	}
	b.Exchange(&DrawingInput{Epoch: second.Epoch, Points: points})
	queued := <-link.send
	r.permission("4", false)
	if queued.Valid() || r.current != link {
		t.Fatal("revocation must release only the affected watcher")
	}
	a.Close()
	if r.current != nil || link.ctx.Err() == nil {
		t.Fatal("last release left the relay running")
	}
}
