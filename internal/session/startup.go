package session

import (
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"path/filepath"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/storage"
)

const (
	heartbeatInterval          = 15 * time.Minute
	affinitiesMaxAge           = 24 * time.Hour
	userAffinitiesMaxAge       = 8 * time.Hour
	meaningfullyOnlineDelay    = 5 * time.Minute
	meaningfullyOnlineCooldown = time.Hour
)

type startupState struct {
	startupCandidatesState
	AffinitiesFetchedAt  map[string]int64 `json:"affinitiesFetchedAt,omitempty"`
	UserAffinitiesAt     map[string]int64 `json:"userAffinitiesAt,omitempty"`
	MeaningfullyOnlineAt map[string]int64 `json:"meaningfullyOnlineAt,omitempty"`
}

func (s *Session) runStartup(ctx context.Context) {
	me, _ := s.State().Me()
	uid := me.ID.String()
	file := storage.NewFile(filepath.Join(s.opts.DataDir, "startup.json"))
	defer s.startCandidateRequests(ctx, file, uid)()

	go s.fetchGuildAffinities(ctx, file, uid)
	go s.reportMeaningfullyOnline(ctx, file, uid)
	<-ctx.Done()
}

func (s *Session) fetchGuildAffinities(ctx context.Context, file *storage.File, uid string) {
	var p startupState
	if err := file.Load(&p); err == nil && time.Now().UnixMilli()-p.AffinitiesFetchedAt[uid] <= affinitiesMaxAge.Milliseconds() {
		return
	}
	if _, err := startupGET(ctx, s.rest, "/users/@me/affinities/guilds", 0); err != nil {
		s.log.Debug("fetch guild affinities", "err", err)
		return
	}
	s.updateStartupState(file, func(p *startupState) {
		if p.AffinitiesFetchedAt == nil {
			p.AffinitiesFetchedAt = make(map[string]int64)
		}
		p.AffinitiesFetchedAt[uid] = time.Now().UnixMilli()
	})
}

func (s *Session) reportMeaningfullyOnline(ctx context.Context, file *storage.File, uid string) {
	if !sleepCtx(ctx, meaningfullyOnlineDelay) {
		return
	}
	ps := s.State().SettingsProto()
	if v := ps.GetNotifications().GetNotifyFriendsOnComeOnline(); v != nil && !v.GetValue() {
		return
	}
	if status := ps.GetStatus().GetStatus().GetValue(); status != "" && status != "online" {
		return
	}
	var p startupState
	if err := file.Load(&p); err == nil && time.Now().UnixMilli()-p.MeaningfullyOnlineAt[uid] < meaningfullyOnlineCooldown.Milliseconds() {
		return
	}
	if _, err := s.rest.Do(ctx, http.MethodPost, "/users/@me/meaningfully-online", nil, nil); err != nil {
		if ae, ok := errorsAsAPI(err); !ok || ae.Status != http.StatusTooManyRequests {
			s.log.Debug("meaningfully online", "err", err)
			return
		}
	}
	s.updateStartupState(file, func(p *startupState) {
		if p.MeaningfullyOnlineAt == nil {
			p.MeaningfullyOnlineAt = map[string]int64{}
		}
		p.MeaningfullyOnlineAt[uid] = time.Now().UnixMilli()
	})
}

func (s *Session) runHeartbeat(ctx context.Context, t *tracker) {
	var last time.Time
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		if s.focused.Load() && (last.IsZero() || time.Since(last) >= heartbeatInterval) {
			t.heartbeat(ctx)
			last = time.Now()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func runTelemetry(ctx context.Context, t *tracker) {
	d := time.Duration(rand.Int64N(int64(59*time.Minute))) + time.Minute
	for sleepCtx(ctx, d) {
		t.telemetry(ctx)
		d = max(time.Hour+time.Duration(rand.Int64N(int64(12*time.Minute)))-6*time.Minute, time.Minute)
	}
}

func (s *Session) updateStartupState(file *storage.File, fn func(*startupState)) {
	var p startupState
	if err := file.Update(&p, func() error { fn(&p); return nil }); err != nil {
		s.log.Warn("save startup state", "err", err)
	}
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

func errorsAsAPI(err error) (*httpx.APIError, bool) {
	return errors.AsType[*httpx.APIError](err)
}
