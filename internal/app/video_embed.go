package app

import (
	"context"
	"crypto/rand"
	"errors"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

type VideoEmbed struct {
	Provider string `json:"provider"`
	VideoID  string `json:"videoId"`
	Start    int    `json:"start"`
	End      int    `json:"end"`
	Surface  string `json:"surface"`
}

var youTubeID = regexp.MustCompile(`^[a-zA-Z0-9_-]{11}$`)

func (video VideoEmbed) valid() bool {
	if video.Provider == "tiktok" {
		if video.Surface != "chat" || video.Start != 0 || video.End != 0 || video.VideoID == "" || video.VideoID[0] == '0' {
			return false
		}
		_, err := strconv.ParseUint(video.VideoID, 10, 64)
		return err == nil
	}
	if video.Provider != "youtube" || !youTubeID.MatchString(video.VideoID) {
		return false
	}
	switch video.Surface {
	case "chat":
		return video.Start >= 0 && video.Start <= math.MaxInt32 &&
			(video.End == 0 || video.End > video.Start && video.End <= math.MaxInt32)
	case "changelog", "gallery":
		return video.Start == 0 && video.End == 0
	}
	return false
}

func (video VideoEmbed) playerOptions() (src, query string, fullscreen bool) {
	if video.Provider == "tiktok" {
		return "https://www.tiktok.com/player/v1/" + video.VideoID, "", true
	}
	params := url.Values{"enablejsapi": {"1"}, "rel": {"0"}, "controls": {"1"}}
	switch video.Surface {
	case "changelog":
		params.Set("controls", "0")
		params.Set("fs", "0")
	case "gallery":
		params.Set("mute", "1")
		params.Set("iv_load_policy", "3")
	case "chat":
		if video.Start > 0 {
			params.Set("start", strconv.Itoa(video.Start))
		}
		if video.End > 0 {
			params.Set("end", strconv.Itoa(video.End))
		}
	}
	return "https://www.youtube-nocookie.com/embed/" + video.VideoID, params.Encode(), video.Surface != "changelog"
}

type videoEmbedHost struct {
	lease   *paymentSDKLease
	ctx     context.Context
	view    *videoEmbedView
	events  chan string
	claimed chan struct{}
	claim   sync.Once
}

func (h *videoEmbedHost) receive(event string) {
	switch event {
	case "ready", "playing", "paused", "ended":
		select {
		case h.events <- event:
			return
		default:
		}
	}
	if h.lease.revoked.CompareAndSwap(false, true) {
		go h.lease.revoke()
	}
}

func (h *videoEmbedHost) awaitClaim() {
	select {
	case <-h.claimed:
	case <-h.ctx.Done():
	case <-time.After(15 * time.Second):
		h.lease.revoke()
	}
}

func (s *AppService) StartVideoEmbed(ctx context.Context, account snowflake.ID, sessionID string, video VideoEmbed, document string) (string, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return "", err
	}
	if !video.valid() {
		return "", errors.New("invalid video embed")
	}
	lease, err := s.newSDKLease(window, account, sessionID, document)
	if err != nil {
		return "", err
	}
	if !lease.valid() {
		return "", session.ErrNotLoggedIn
	}
	h := &videoEmbedHost{lease: lease, events: make(chan string, 8), claimed: make(chan struct{})}
	h.ctx, lease.cancelStartup = context.WithCancel(s.c.app.Load().Context())
	lease.info.ID, lease.videoEmbed = rand.Text(), h
	if !lease.owner.track(lease) {
		lease.cancelStartup()
		return "", session.ErrNotLoggedIn
	}
	startup, cancel := context.WithTimeout(ctx, paymentSDKStartupTimeout)
	defer cancel()
	stop := context.AfterFunc(h.ctx, cancel)
	defer stop()
	h.view, err = newVideoEmbedView(startup, lease, video, h.receive)
	if err != nil || !lease.attachNative(h.view.close, nil) || startup.Err() != nil || !lease.valid() || !lease.owner.add(lease) {
		lease.revoke()
		if err != nil {
			return "", err
		}
		return "", session.ErrNotLoggedIn
	}
	go h.awaitClaim()
	return lease.info.ID, nil
}

func (s *AppService) videoEmbedPlayer(ctx context.Context, id, document string) (*videoEmbedHost, error) {
	lease, err := s.guestLease(ctx, id, document)
	if err != nil {
		return nil, err
	}
	if lease.videoEmbed == nil {
		return nil, session.ErrNotLoggedIn
	}
	return lease.videoEmbed, nil
}

func (s *AppService) StopVideoEmbed(ctx context.Context, id, document string) error {
	h, err := s.videoEmbedPlayer(ctx, id, document)
	if err != nil {
		return err
	}
	h.lease.revoke()
	return nil
}

func (s *AppService) LayoutVideoEmbed(ctx context.Context, id string, bounds MainActivityBounds, document string) error {
	h, err := s.videoEmbedPlayer(ctx, id, document)
	if err != nil {
		return err
	}
	if !bounds.valid() {
		return errors.New("invalid player bounds")
	}
	if err := h.view.layout(ctx, bounds); err != nil {
		h.lease.revoke()
		return err
	}
	if bounds.Visible {
		h.claim.Do(func() { close(h.claimed) })
	}
	return nil
}

func (s *AppService) PauseVideoEmbed(ctx context.Context, id, document string) error {
	h, err := s.videoEmbedPlayer(ctx, id, document)
	if err != nil {
		return err
	}
	return h.view.pause(ctx)
}

func (s *AppService) NextVideoEmbedEvent(ctx context.Context, id, document string) (string, error) {
	h, err := s.videoEmbedPlayer(ctx, id, document)
	if err != nil {
		return "", err
	}
	select {
	case event := <-h.events:
		return event, nil
	case <-h.ctx.Done():
		return "", session.ErrNotLoggedIn
	case <-ctx.Done():
		return "", ctx.Err()
	}
}
