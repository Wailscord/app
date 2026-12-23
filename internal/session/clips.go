package session

import (
	"context"
	"encoding/base64"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errCapture = errors.New("clip capture requires a live screen share")

type clipAccess struct {
	s                *Session
	st               *state.State
	ctx              context.Context
	generation       uint64
	account          snowflake.ID
	sessionID, token string
	premium          bool
}

func (s *Session) retireClipsLocked() {
	if s.cancelClips != nil {
		s.cancelClips()
		s.premiumClips, s.cancelClips = nil, nil
	}
}

func (s *Session) clipAccess(ctx context.Context, account snowflake.ID, sessionID string, premium bool) (*clipAccess, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	live := &s.embeddedActivities
	if !s.activeAccount(account) || sessionID == "" || live.conn != s.conn || live.sessionID != sessionID || live.ctx == nil || live.ctx.Err() != nil || s.token == "" {
		return nil, ErrNotLoggedIn
	}
	lifetime := live.ctx
	if premium {
		if !s.st.ClipsAvailable() {
			return nil, errors.New("clips require Nitro")
		}
		if s.premiumClips == nil || s.premiumClips.Err() != nil {
			s.premiumClips, s.cancelClips = context.WithCancel(live.ctx)
		}
		lifetime = s.premiumClips
	}
	return &clipAccess{s: s, st: s.st, ctx: lifetime, generation: s.loginGeneration, account: account, sessionID: sessionID, token: s.token, premium: premium}, nil
}

func (a *clipAccess) check(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s := a.s
	s.mu.Lock()
	defer s.mu.Unlock()
	live := &s.embeddedActivities
	if a.ctx.Err() != nil || !s.activeAccount(a.account) || live.conn != s.conn || live.sessionID != a.sessionID ||
		s.st != a.st || s.token != a.token || s.loginGeneration != a.generation || a.premium && !a.st.ClipsAvailable() {
		return context.Canceled
	}
	return nil
}

func (v *voiceCall) livePublisher() bool {
	w := v.publisher.active
	return v.stageID == 0 && w != nil && !w.paused && w.generation != 0 && w.link != nil && w.link.Connected() &&
		time.Since(w.last) <= 5*time.Second && time.Since(v.last) <= 5*time.Second
}

func (s *Session) resetClipLocked(v *voiceCall) error {
	if v.recording == nil {
		return nil
	}
	v.recording = nil
	if s.call == v && s.ready.Load() && v.ctx.Err() == nil {
		return v.signal(v.ctx)
	}
	return nil
}

func (a *clipAccess) publisherLocked(ctx context.Context, callID string, share uint32) (*voiceCall, error) {
	if err := a.check(ctx); err != nil {
		return nil, err
	}
	v := a.s.call
	if v == nil || v.st != a.st || v.account != a.account || v.session != a.sessionID || v.id != callID || share == 0 || v.publisher.sequence != share {
		return nil, errCapture
	}
	if _, ok := a.s.voiceAccessLocked(v); !ok || !v.livePublisher() {
		return nil, errCapture
	}
	return v, nil
}

func (s *Session) SetClipCapture(ctx context.Context, account snowflake.ID, sessionID, callID string, share uint32, enabled bool) error {
	a, err := s.clipAccess(ctx, account, sessionID, enabled)
	if err != nil {
		return err
	}
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v, err := a.publisherLocked(ctx, callID, share)
	if !enabled && errors.Is(err, errCapture) {
		return nil
	}
	if err != nil {
		return err
	}
	if !enabled {
		return s.resetClipLocked(v)
	}
	if v.recording != nil {
		return nil
	}
	v.recording = a
	if err := v.signal(ctx); err != nil {
		s.resetClipLocked(v)
		return err
	}
	if err := a.check(ctx); err != nil {
		s.resetClipLocked(v)
		return err
	}
	return nil
}

func (a *clipAccess) gallery(ctx context.Context, operation func(*clips.Store) error) error {
	s := a.s
	s.clipMu.Lock()
	defer s.clipMu.Unlock()
	if err := a.check(ctx); err != nil {
		return err
	}
	store, err := clips.Open(s.opts.DataDir, a.account)
	if err != nil {
		return err
	}
	defer store.Close()
	return operation(store)
}

func (s *Session) ClipLocation(ctx context.Context, account snowflake.ID, sessionID string) (clips.Location, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return clips.Location{}, err
	}
	s.clipMu.Lock()
	defer s.clipMu.Unlock()
	if err := a.check(ctx); err != nil {
		return clips.Location{}, err
	}
	return clips.Locate(s.opts.DataDir, account)
}

func (s *Session) MoveClips(ctx context.Context, account snowflake.ID, sessionID, folder string) (clips.Location, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return clips.Location{}, err
	}
	s.clipMu.Lock()
	defer s.clipMu.Unlock()
	check := func() error { return a.check(ctx) }
	if err := check(); err != nil {
		return clips.Location{}, err
	}
	if err := clips.Move(s.opts.DataDir, account, folder, check); err != nil {
		return clips.Location{}, err
	}
	return clips.Locate(s.opts.DataDir, account)
}

func (s *Session) SaveLocalClip(ctx context.Context, account snowflake.ID, sessionID, callID string, share uint32, input clips.LocalClipInput) (clips.LocalClip, error) {
	a, err := s.clipAccess(ctx, account, sessionID, true)
	if err != nil {
		return clips.LocalClip{}, err
	}
	var enabled *clipAccess
	check := func() error {
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		v, err := a.publisherLocked(ctx, callID, share)
		if err != nil {
			return err
		}
		if v.recording == nil || enabled != nil && v.recording != enabled {
			return errCapture
		}
		enabled = v.recording
		return nil
	}
	if err := check(); err != nil {
		return clips.LocalClip{}, err
	}
	if !input.ValidApplication() || !a.st.ClipApplication(sessionID, input.ApplicationID, input.ApplicationName) {
		input.ApplicationID, input.ApplicationName = "", ""
	}
	var clip clips.LocalClip
	err = a.gallery(ctx, func(store *clips.Store) error {
		var saveErr error
		clip, saveErr = store.Save(input, time.Now().UnixMilli(), check)
		return saveErr
	})
	return clip, err
}

func (s *Session) LocalClips(ctx context.Context, account snowflake.ID, sessionID string) ([]clips.LocalClip, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return nil, err
	}
	var list []clips.LocalClip
	if err := a.gallery(ctx, func(store *clips.Store) error {
		var listErr error
		list, listErr = store.List()
		return listErr
	}); err != nil {
		return nil, err
	}
	if err := a.check(ctx); err != nil {
		return nil, err
	}
	return list, nil
}

func (a *clipAccess) read(ctx context.Context, id string, revision uint32) (clips.LocalClip, []byte, error) {
	var clip clips.LocalClip
	var data []byte
	if err := a.gallery(ctx, func(store *clips.Store) error {
		var readErr error
		clip, data, readErr = store.Read(id, revision)
		return readErr
	}); err != nil {
		return clips.LocalClip{}, nil, err
	}
	if err := a.check(ctx); err != nil {
		return clips.LocalClip{}, nil, err
	}
	return clip, data, nil
}

func (s *Session) ReadLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (string, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return "", err
	}
	_, data, err := a.read(ctx, id, revision)
	if err != nil {
		return "", err
	}
	encoded := base64.StdEncoding.EncodeToString(data)
	if err := a.checkRevision(ctx, id, revision); err != nil {
		return "", err
	}
	return encoded, nil
}

func (s *Session) DeleteLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) error {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return err
	}
	return a.gallery(ctx, func(store *clips.Store) error {
		return store.Delete(id, revision, func() error { return a.check(ctx) })
	})
}

func (s *Session) WithLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32, save func([]byte, func() error) (bool, error)) (bool, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return false, err
	}
	_, data, err := a.read(ctx, id, revision)
	if err != nil {
		return false, err
	}
	return save(data, func() error { return a.checkRevision(ctx, id, revision) })
}

func (s *Session) UploadBoardClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (string, error) {
	a, err := s.clipAccess(ctx, account, sessionID, true)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	stop := context.AfterFunc(a.ctx, cancel)
	defer stop()
	clip, data, err := a.read(ctx, id, revision)
	if err != nil {
		return "", err
	}
	if clip.ApplicationID == "" {
		return "", errors.New("a game is required for Board clips")
	}
	return s.rest.WithHeader("Authorization", a.token).UploadBoardClip(ctx, data, func() error { return a.checkRevision(ctx, id, revision) })
}
