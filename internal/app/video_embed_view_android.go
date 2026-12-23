package app

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/androidhost"
)

const videoEmbedBase = "https://io.github.wailscord"

type videoEmbedView struct {
	lease  *paymentSDKLease
	video  VideoEmbed
	closed chan struct{}
	once   sync.Once
	events chan string

	mu      sync.Mutex
	guest   *androidhost.Guest
	visible bool
	paused  bool
	started bool
	timer   *time.Timer
}

func newVideoEmbedView(ctx context.Context, lease *paymentSDKLease, video VideoEmbed, receive func(string)) (*videoEmbedView, error) {
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return nil, err
	}
	rules, err := videoEmbedRules(lease.parentDocumentOrigin)
	if err != nil {
		return nil, err
	}
	src, _, fullscreen := video.playerOptions()
	v := &videoEmbedView{lease: lease, video: video, closed: make(chan struct{}), events: make(chan string, 17)}
	v.guest, err = androidhost.OpenGuest(androidhost.GuestOptions{
		Base: videoEmbedBase + "/", HTML: guestWrapper(src), Rules: rules, Fullscreen: fullscreen,
	}, "true", v.push)
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		v.close()
		return nil, err
	}
	go v.relay(receive)
	return v, nil
}

func (v *videoEmbedView) push(event string) {
	if event == "failed" || len(v.events) < cap(v.events)-1 {
		select {
		case v.events <- event:
		default:
		}
	}
}

func (v *videoEmbedView) relay(receive func(string)) {
	for {
		select {
		case <-v.closed:
			return
		case event := <-v.events:
			v.mu.Lock()
			hidden := !v.visible
			if event == "ready" && v.timer != nil {
				v.timer.Stop()
			}
			v.mu.Unlock()
			switch event {
			case "playing":
				if hidden {
					continue
				}
			case "ready", "paused", "ended", "failed":
			default:
				continue
			}
			receive(event)
			if event == "failed" {
				v.close()
				return
			}
		}
	}
}

func (v *videoEmbedView) close() <-chan struct{} {
	v.once.Do(func() {
		go func() {
			v.guest.Close()
			close(v.closed)
		}()
	})
	return v.closed
}

func (v *videoEmbedView) layout(ctx context.Context, bounds MainActivityBounds) error {
	if !bounds.valid() {
		return errors.New("invalid video embed layout")
	}
	if err := paymentSDKDocumentValid(ctx, v.lease.document); err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.visible && !bounds.Visible {
		if err := v.pauseLocked(); err != nil {
			return err
		}
	}
	v.visible = bounds.Visible
	if err := v.guest.Layout(bounds.Left, bounds.Top, bounds.Width, bounds.Height, bounds.Visible); err != nil {
		return err
	}
	if !bounds.Visible || v.started {
		return nil
	}
	v.started = true
	v.timer = time.AfterFunc(30*time.Second, func() { v.push("failed") })
	src, query, fullscreen := v.video.playerOptions()
	script, err := guestScript(videoEmbedBootstrap, map[string]any{
		"appOrigin": videoEmbedBase, "playerURL": src, "options": query, "fullscreen": fullscreen, "autoplay": !v.paused,
	})
	if err != nil {
		return err
	}
	return v.guest.Run(script)
}

func (v *videoEmbedView) pause(context.Context) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.pauseLocked()
}

func (v *videoEmbedView) pauseLocked() error {
	v.paused = true
	if !v.started {
		return nil
	}
	return v.guest.Run("window.pauseVideoEmbed(),true")
}
