package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/identity"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/settingsproto"
)

type settingsDoer func(context.Context, *httpx.Request) (*httpx.Response, error)

func (f settingsDoer) Do(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
	return f(ctx, req)
}

func echoSettings(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
	body, err := io.ReadAll(req.Body)
	return &httpx.Response{Status: 200, Body: body}, err
}

func statusSession(ctx context.Context) *Session {
	s := &Session{
		bus: &bus.Bus{}, conn: gateway.New(gateway.Options{}), st: state.New(), id: &identity.Identity{},
		rest: rest.New(settingsDoer(echoSettings)), runCtx: ctx, log: slog.New(slog.DiscardHandler),
		settingsWriter: make(chan struct{}, 1),
	}
	s.activity.begin()
	return s
}

func TestStatusSaveAndExpiry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		var mu sync.Mutex
		var sent []gateway.Presence
		s.watchPresence(ctx, nil, func() time.Duration { return 0 }, func(_ context.Context, p gateway.Presence) error {
			mu.Lock()
			sent = append(sent, p)
			mu.Unlock()
			return nil
		})
		check := func(count int, status, text string) {
			t.Helper()
			synctest.Wait()
			mu.Lock()
			defer mu.Unlock()
			if len(sent) != count || sent[count-1].Status != status {
				t.Fatalf("sent %v, want %d sends ending in %s", sent, count, status)
			}
			var acts []struct {
				State string `json:"state"`
				Type  int    `json:"type"`
			}
			if err := json.Unmarshal(sent[count-1].Activities, &acts); err != nil {
				t.Fatal(err)
			}
			if text == "" && len(acts) != 0 || text != "" && (len(acts) != 1 || acts[0].State != text || acts[0].Type != 4) {
				t.Fatalf("activities = %v, want custom status %q", acts, text)
			}
		}
		save := func(patch string) {
			t.Helper()
			if err := s.UpdateSettings(ctx, settingsproto.TypePreloadedUserSettings, json.RawMessage(patch)); err != nil {
				t.Fatal(err)
			}
		}
		s.ready.Store(true)
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		check(1, "online", "")
		now := time.Now().UnixMilli()
		save(fmt.Sprintf(`{"status":{"status":"dnd","statusExpiresAtMs":"%d","customStatus":{"text":"busy","expiresAtMs":"%d"}}}`, now+5000, now+1000))
		check(2, "dnd", "busy")
		s.bus.Publish(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", nil)
		check(2, "dnd", "busy")
		time.Sleep(time.Second)
		check(3, "dnd", "")
		time.Sleep(4 * time.Second)
		check(4, "online", "")
		time.Sleep(20 * time.Second)
		now = time.Now().UnixMilli()
		save(fmt.Sprintf(`{"status":{"status":"idle","statusExpiresAtMs":"0","customStatus":{"text":"away","expiresAtMs":"%d"}}}`, now+2000))
		check(5, "idle", "away")
		save(`{"status":{"customStatus":null}}`)
		check(6, "idle", "")
		time.Sleep(2 * time.Second)
		check(6, "idle", "")
		save(fmt.Sprintf(`{"status":{"status":"invisible","customStatus":{"text":"later","expiresAtMs":"%d"}}}`, now+4000))
		check(7, "invisible", "")
		cancel()
		time.Sleep(3 * time.Second)
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		check(7, "invisible", "")
	})
}

func TestAccountLocale(t *testing.T) {
	s, err := New(Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	initial, system, languages := s.id.Locale(), s.id.SystemLocale(), s.id.AcceptLanguage()
	patch := func(value string) string {
		t.Helper()
		encoded, err := state.New().SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(value))
		if err != nil {
			t.Fatal(err)
		}
		return encoded
	}
	var seen []string
	record := func(bus.Event) { seen = append(seen, s.id.Locale()) }
	s.bus.Subscribe(TopicDispatchPrefix+"READY", record)
	s.bus.Subscribe(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", record)
	ready := patch(`{"localization":{"locale":"de"}}`)
	s.onDispatch(gateway.Dispatch{Type: "READY", Seq: 1, Data: fmt.Appendf(nil, `{"user":{"id":"42"},"user_settings_proto":%q}`, ready)})
	for i, value := range []string{`{"status":{"status":"online"}}`, `{"localization":{"locale":"fr"}}`} {
		s.onDispatch(gateway.Dispatch{Type: "USER_SETTINGS_PROTO_UPDATE", Seq: int64(i + 2),
			Data: fmt.Appendf(nil, `{"partial":true,"settings":{"type":1,"proto":%q}}`, patch(value))})
	}
	if !slices.Equal(seen, []string{"de", "de", "fr"}) {
		t.Fatalf("locales visible to dispatch observers: %v", seen)
	}
	if s.id.SystemLocale() != system || s.id.AcceptLanguage() != languages {
		t.Fatal("an interface change replaced the host language preferences")
	}
	s.endSession()
	if got := s.id.Locale(); got != initial {
		t.Fatalf("logged out with locale %q, want %q", got, initial)
	}
}

func TestUpdateSettingsWaitsForReply(t *testing.T) {
	s := statusSession(t.Context())
	s.userID, s.token = "42", "first"
	save := func(ctx context.Context, edit string) error {
		return s.UpdateSettings(ctx, settingsproto.TypePreloadedUserSettings, json.RawMessage(edit))
	}
	if err := save(t.Context(), `{"localization":{"locale":"ja","timezoneOffset":60,"timezoneName":"Europe/Bratislava"}}`); err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Header.Get("Authorization") != "first" {
			t.Fatal("settings request not bound to the original login")
		}
		if got := s.id.Locale(); got != "ja" {
			t.Fatalf("locale before reply = %q, want ja", got)
		}
		if loc := s.State().SettingsProto().GetLocalization(); loc.GetTimezoneOffset().GetValue() != 60 || loc.GetTimezoneName() == nil {
			t.Fatalf("cached localization changed before reply: %v", loc)
		}
		return echoSettings(ctx, req)
	}))
	const edit = `{"localization":{"timezoneOffset":0,"timezoneName":null}}`
	if err := save(extension.WithAccount(t.Context(), 43), edit); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("save for another account = %v; want offline", err)
	}
	if err := save(extension.WithAccount(t.Context(), 42), edit); err != nil {
		t.Fatal(err)
	}
	loc := s.State().SettingsProto().GetLocalization()
	if s.id.Locale() != "ja" || loc.GetLocale().GetValue() != "ja" || loc.GetTimezoneOffset() == nil || loc.GetTimezoneOffset().GetValue() != 0 || loc.GetTimezoneName() != nil {
		t.Fatalf("localization after reply = %v", loc)
	}
	s.rest = rest.New(settingsDoer(echoSettings))
	if err := save(t.Context(), `{"localization":{"locale":"de"}}`); err != nil {
		t.Fatal(err)
	}
	if got := s.id.Locale(); got != "de" {
		t.Fatalf("locale after reply = %q, want de", got)
	}
}

func TestFrecencyAccountSwitch(t *testing.T) {
	s := statusSession(t.Context())
	s.userID = "42"
	stale := extension.WithAccount(t.Context(), 41)
	active := extension.WithAccount(t.Context(), 42)
	patch := json.RawMessage(`{"favoriteEmojis":{"emojis":["heart"]}}`)
	encoded, err := s.State().SettingsPatch(settingsproto.TypeFrecencyUserSettings, patch)
	if err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(settingsDoer(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
		if !extension.MatchesLogin(ctx, s.userID, 0, false) {
			t.Fatal("sent a request for the previous login")
		}
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q}`, encoded)}, nil
	}))
	if _, err := s.LoadFrecency(stale); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("read for another account = %v, want offline", err)
	}
	if err := s.UpdateSettings(stale, settingsproto.TypeFrecencyUserSettings, patch); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("write for another account = %v, want offline", err)
	}
	raw, err := s.LoadFrecency(active)
	if err != nil {
		t.Fatal(err)
	}
	var settings struct {
		FavoriteEmojis struct{ Emojis []string } `json:"favoriteEmojis"`
	}
	if err := json.Unmarshal(raw, &settings); err != nil || !slices.Equal(settings.FavoriteEmojis.Emojis, []string{"heart"}) {
		t.Fatalf("loaded favorites = %s, %v", raw, err)
	}
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		s.mu.Lock()
		s.st, s.userID = state.New(), "43"
		s.mu.Unlock()
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q}`, encoded)}, nil
	}))
	if raw, err := s.LoadFrecency(active); !errors.Is(err, ErrNotLoggedIn) || raw != nil || s.State().FrecencySettings() != nil {
		t.Fatalf("late favorites after switching = %s, %v", raw, err)
	}
}

func TestMessagingPrivacyEdits(t *testing.T) {
	s := statusSession(t.Context())
	s.userID = "42"
	save := func(edit string) *settingsproto.PrivacySettings {
		t.Helper()
		if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(edit)); err != nil {
			t.Fatal(err)
		}
		return s.State().SettingsProto().GetPrivacy()
	}
	save(`{"privacy":{
		"defaultGuildsRestricted":true,"restrictedGuildIds":["175928847299117063"],
		"messageRequestRestrictedGuildIds":["200"],"activityRestrictedGuildIds":["300"],
		"activityJoiningRestrictedGuildIds":["400"],"friendSourceFlags":14
	}}`)
	p := save(`{"privacy":{"defaultGuildsRestrictedV2":false}}`)
	if p.DefaultGuildsRestrictedV2 == nil || p.DefaultGuildsRestrictedV2.Value ||
		!slices.Equal(p.RestrictedGuildIds, []uint64{175928847299117063}) {
		t.Fatalf("new-server default changed existing DMs: %v", p)
	}
	err := s.ExtensionAccess().UpdateUserSettings(extension.WithAccount(t.Context(), 42),
		json.RawMessage(`{"privacy":{"hideFriendRequestNotes":true,"friendSourceFlags":0}}`))
	if err != nil {
		t.Fatal(err)
	}
	p = save(`{"privacy":{"restrictedGuildIds":[],"slayerSdkReceiveDmsInGame":"SLAYER_SDK_RECEIVE_IN_GAME_DMS_NONE"}}`)
	if len(p.RestrictedGuildIds) != 0 || p.GetSlayerSdkReceiveDmsInGame() != settingsproto.SlayerSDKReceiveInGameDMs_SLAYER_SDK_RECEIVE_IN_GAME_DMS_NONE ||
		p.FriendSourceFlags == nil || p.FriendSourceFlags.Value != 0 || !p.GetHideFriendRequestNotes().GetValue() ||
		!slices.Equal(p.MessageRequestRestrictedGuildIds, []uint64{200}) ||
		!slices.Equal(p.ActivityRestrictedGuildIds, []uint64{300}) ||
		!slices.Equal(p.ActivityJoiningRestrictedGuildIds, []uint64{400}) {
		t.Fatalf("clearing DM exceptions changed other permissions: %v", p)
	}
}

func TestConcurrentExtensionAndDesktopSettings(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.userID = "42"
		entered, resume := make(chan struct{}), make(chan struct{})
		s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			select {
			case <-entered:
			default:
				close(entered)
				<-resume
			}
			return echoSettings(ctx, req)
		}))
		results := make(chan error, 2)
		go func() {
			results <- s.UpdateSettings(ctx, settingsproto.TypePreloadedUserSettings,
				json.RawMessage(`{"appearance":{"theme":"MIDNIGHT","developerMode":true}}`))
		}()
		<-entered
		go func() {
			results <- s.ExtensionAccess().UpdateUserSettings(extension.WithAccount(ctx, 42),
				json.RawMessage(`{"appearance":{"developerMode":false,"timestampHourCycle":"H23"}}`))
		}()
		revoked, revoke := context.WithCancel(ctx)
		denied := make(chan error, 1)
		go func() {
			denied <- s.ExtensionAccess().UpdateUserSettings(extension.WithAccount(revoked, 42),
				json.RawMessage(`{"appearance":{"theme":"LIGHT"}}`))
		}()
		synctest.Wait()
		revoke()
		if err := <-denied; !errors.Is(err, context.Canceled) {
			t.Fatalf("revoked extension edit = %v; want canceled", err)
		}
		close(resume)
		for range 2 {
			if err := <-results; err != nil {
				t.Fatal(err)
			}
		}
		got := s.State().SettingsProto().GetAppearance()
		if got.GetTheme() != settingsproto.Theme_MIDNIGHT || got.GetDeveloperMode() || got.GetTimestampHourCycle() != settingsproto.TimestampHourCycle_H23 {
			t.Fatalf("concurrent appearance saves lost an edit: %v", got)
		}
	})
}

func TestQueuedSettingsRejectReauthentication(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := statusSession(t.Context())
		s.userID = "42"
		s.ready.Store(true)
		d := s.ExtensionAccess()
		ctx := sdk.WithLogin(t.Context(), d.CurrentLogin())
		s.settingsWriter <- struct{}{}
		result := make(chan error, 1)
		go func() {
			result <- d.UpdateUserSettings(ctx, json.RawMessage(`{"status":{"status":"idle"}}`))
		}()
		synctest.Wait()
		s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{}`)})
		<-s.settingsWriter
		if err := <-result; !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("queued settings edit crossed the authorization boundary: %v", err)
		}
	})
}

func TestSettingsGuardSeesCompletedDesktopSave(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx := extension.WithAccount(t.Context(), 42)
		s := statusSession(ctx)
		s.userID = "42"
		entered, resume := make(chan struct{}), make(chan struct{})
		s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			select {
			case <-entered:
				return nil, errors.New("unexpected second PATCH")
			default:
				close(entered)
				<-resume
				return echoSettings(ctx, req)
			}
		}))
		desktop, agent := make(chan error, 1), make(chan error, 1)
		go func() {
			desktop <- s.UpdateSettings(ctx, settingsproto.TypePreloadedUserSettings,
				json.RawMessage(`{"audioContextSettings":{"user":{"4":{"soundboardMuted":true}}}}`))
		}()
		<-entered
		denied := errors.New("private caller")
		guarded := sdk.WithSettingsGuard(ctx, func() (*int, error) {
			if s.State().SettingsProto().GetAudioContextSettings().GetUser()[4].GetSoundboardMuted() {
				return nil, denied
			}
			return nil, nil
		})
		go func() {
			agent <- s.ExtensionAccess().UpdateUserSettings(guarded, json.RawMessage(`{"audioContextSettings":{"user":{}}}`))
		}()
		synctest.Wait()
		close(resume)
		if err := <-desktop; err != nil {
			t.Fatal(err)
		}
		if err := <-agent; !errors.Is(err, denied) {
			t.Fatalf("queued settings save = %v, want private caller denial", err)
		}
	})
}

func TestGuardedSettingsVersionConflict(t *testing.T) {
	s := statusSession(t.Context())
	s.userID = "42"
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		var body struct {
			Version *int `json:"required_data_version"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		if body.Version == nil || *body.Version != 7 {
			t.Fatal("sent a settings replacement without the checked version")
		}
		saved, err := settingsproto.Encode(&settingsproto.PreloadedUserSettings{Versions: &settingsproto.Versions{DataVersion: 8}})
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q,"out_of_date":true}`, saved)}, err
	}))
	ctx := sdk.WithSettingsGuard(extension.WithAccount(t.Context(), 42), func() (*int, error) { return new(7), nil })
	err := s.ExtensionAccess().UpdateUserSettings(ctx, json.RawMessage(`{"audioContextSettings":{"user":{}}}`))
	if err == nil || s.State().SettingsProto().GetVersions().GetDataVersion() != 8 {
		t.Fatalf("stale edit should fail and load version 8, got %v and %v", err, s.State().SettingsProto())
	}
}

func TestStatusFailedOrSupersededSave(t *testing.T) {
	for _, tc := range []struct {
		name string
		do   settingsDoer
	}{
		{"network failure", func(context.Context, *httpx.Request) (*httpx.Response, error) {
			return nil, errors.New("offline")
		}},
		{"undecodable settings", func(context.Context, *httpx.Request) (*httpx.Response, error) {
			return &httpx.Response{Status: 200, Body: []byte(`{"settings":"?"}`)}, nil
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := statusSession(t.Context())
			s.rest = rest.New(tc.do)
			err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"idle"}}`))
			if err == nil || s.State().SettingsProto() != nil {
				t.Fatalf("failed save returned %v and left settings %v", err, s.State().SettingsProto())
			}
		})
	}
	t.Run("server kept newer version", func(t *testing.T) {
		s := statusSession(t.Context())
		saved, err := settingsproto.Encode(&settingsproto.PreloadedUserSettings{
			Status: &settingsproto.StatusSettings{CustomStatus: &settingsproto.CustomStatus{Text: "elsewhere"}},
		})
		if err != nil {
			t.Fatal(err)
		}
		s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
			body := fmt.Sprintf(`{"settings":%q,"out_of_date":true}`, saved)
			return &httpx.Response{Status: 200, Body: []byte(body)}, nil
		}))
		err = s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"customStatus":null}}`))
		if err == nil || s.State().SettingsProto().GetStatus().GetCustomStatus().GetText() != "elsewhere" {
			t.Fatalf("conflicting save returned %v and left settings %v", err, s.State().SettingsProto())
		}
	})
	t.Run("changed login", func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.token = "first"
		s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			cancel()
			s.token = "second"
			if req.Header.Get("Authorization") != "first" {
				t.Fatal("pending save could use the next login")
			}
			s.conn = gateway.New(gateway.Options{})
			s.st = state.New()
			s.runCtx = t.Context()
			return echoSettings(ctx, req)
		}))
		err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"invisible"}}`))
		if !errors.Is(err, ErrNotLoggedIn) || s.State().SettingsProto() != nil {
			t.Fatalf("late save returned %v and left settings %v", err, s.State().SettingsProto())
		}
	})
}
