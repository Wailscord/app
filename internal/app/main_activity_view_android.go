package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/androidhost"
)

const mainActivityViewAvailable = true

type mainActivityView struct {
	lease   *paymentSDKLease
	closed  chan struct{}
	once    sync.Once
	packets chan string
	timer   *time.Timer

	mu             sync.Mutex
	guest          *androidhost.Guest
	visible        bool
	passive, muted bool
	tooltipShown   bool
}

func newMainActivityView(ctx context.Context, lease *paymentSDKLease, origin, guestURL string, receive func(epoch uint64, packet string)) (*mainActivityView, error) {
	rules, err := mainActivityGuestRules(ctx, lease, origin, guestURL)
	if err != nil {
		return nil, err
	}
	document, _, _ := strings.Cut(guestURL, "#")
	v := &mainActivityView{lease: lease, muted: true, closed: make(chan struct{}), packets: make(chan string, 33)}
	v.guest, err = openGuest(androidhost.GuestOptions{HTML: guestWrapper(origin), Document: document, Rules: rules}, mainActivityBootstrap,
		map[string]any{"guestOrigin": origin, "guestURL": guestURL, "limit": mainActivityRequestLimit, "muted": true}, v.push)
	if err != nil {
		return nil, err
	}
	if ctx.Err() != nil || !lease.valid() {
		v.close()
		return nil, errors.New("activity lease expired")
	}
	v.timer = time.AfterFunc(30*time.Second, func() { v.push("failed") })
	go v.relay(receive)
	return v, nil
}

func (v *mainActivityView) push(packet string) {
	if packet != "failed" && len(v.packets) >= cap(v.packets)-1 {
		packet = "failed"
	}
	select {
	case v.packets <- packet:
	default:
	}
}

func (v *mainActivityView) relay(receive func(uint64, string)) {
	loaded := false
	for {
		select {
		case <-v.closed:
			return
		case packet := <-v.packets:
			if packet == "loaded" {
				v.timer.Stop()
				if loaded {
					packet = "failed"
				}
				loaded = true
			}
			packet = v.accept(packet)
			if packet == "" {
				continue
			}
			receive(1, packet)
			if packet == "failed" {
				v.close()
				return
			}
		}
	}
}

func (v *mainActivityView) accept(packet string) string {
	v.mu.Lock()
	active := v.visible && !v.passive
	previewed := v.visible && v.passive
	v.mu.Unlock()
	switch {
	case packet == "failed", packet == "loaded", packet == "audible", packet == "silent":
		return packet
	case packet == "expand":
		if previewed {
			return packet
		}
	case strings.HasPrefix(packet, "["):
		if len(packet) <= mainActivityRequestLimit {
			return packet
		}
	case strings.HasPrefix(packet, "{"):
		return v.share(packet, active)
	}
	return ""
}

func (v *mainActivityView) share(packet string, active bool) string {
	var in struct {
		Manifest string   `json:"manifest"`
		Files    []string `json:"files"`
	}
	if json.Unmarshal([]byte(packet), &in) != nil || len(in.Manifest) > mainActivityRequestLimit || len(in.Files) == 0 || len(in.Files) > 10 {
		return ""
	}
	for _, file := range in.Files {
		if file == "" || len(file) > 14_000_000 {
			return ""
		}
	}
	h := v.lease.main
	if !active || !h.location.assignedFrame() || h.staged.Load() != nil {
		return in.Manifest
	}
	h.staged.Store(&activityContentInput{packet: in.Manifest, files: in.Files})
	return "share"
}

func (v *mainActivityView) close() <-chan struct{} {
	v.once.Do(func() {
		go func() {
			v.guest.Close()
			close(v.closed)
		}()
	})
	return v.closed
}

func (v *mainActivityView) layout(ctx context.Context, bounds MainActivityBounds) error {
	if !bounds.valid() || bounds.PopOut {
		return errors.New("invalid activity layout")
	}
	if err := paymentSDKDocumentValid(ctx, v.lease.document); err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if muted := bounds.Muted || !bounds.Visible; muted != v.muted {
		if err := v.command("setActivityMuted", muted); err != nil {
			return err
		}
		v.muted = muted
	}
	if !bounds.Visible && v.tooltipShown {
		if err := v.command("setActivityTooltip", nil); err != nil {
			return err
		}
		v.tooltipShown = false
	}
	if v.passive != bounds.passive {
		if err := v.guest.Layout(bounds.Left, bounds.Top, bounds.Width, bounds.Height, false); err != nil {
			return err
		}
		if err := v.command("setActivityPassive", bounds.passive); err != nil {
			return err
		}
		v.passive = bounds.passive
	}
	v.visible = bounds.Visible
	return v.guest.Layout(bounds.Left, bounds.Top, bounds.Width, bounds.Height, bounds.Visible)
}

func (v *mainActivityView) command(name string, arg any) error {
	raw, err := json.Marshal(arg)
	if err != nil {
		return err
	}
	return v.guest.Run("window." + name + "(" + string(raw) + ")")
}

func (v *mainActivityView) post(_ context.Context, epoch uint64, packet []byte) error {
	if epoch != 1 {
		return nil
	}
	if len(packet) == 0 || len(packet) > mainActivityReplyLimit || packet[0] != '[' || !json.Valid(packet) {
		return errors.New("invalid activity response")
	}
	return v.command("postToActivity", string(packet))
}

func (v *mainActivityView) tooltip(_ context.Context, tip *activityTooltip) error {
	packet, err := json.Marshal(tip)
	if err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if err := v.command("setActivityTooltip", string(packet)); err != nil {
		return err
	}
	v.tooltipShown = tip != nil
	return nil
}
