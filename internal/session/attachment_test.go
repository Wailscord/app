package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const attachmentReady = `{"user":{"id":"1"},"guilds":[{"id":"10","properties":{"owner_id":"2"},
	"roles":[{"id":"10","permissions":"66560"}],"channels":[{"id":"11","type":16}],
	"threads":[{"id":"12","parent_id":"11","type":19}]}]}`

const attachmentMessage = `{"channel_id":"12","id":"13","attachments":[{"id":"14","filename":"abc","url":"https://cdn.discordapp.com/attachments/12/14/abc","size":3}]}`

func attachmentSession(t *testing.T) *Session {
	t.Helper()
	s := &Session{st: state.New(), conn: gateway.New(gateway.Options{}), userID: "1", token: "first"}
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	t.Cleanup(s.cancel)
	s.ready.Store(true)
	if err := s.st.Apply("READY", json.RawMessage(attachmentReady)); err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("unexpected message request")
		return nil, nil
	}))
	return s
}

func TestBackupCodeExportScope(t *testing.T) {
	s := attachmentSession(t)
	if _, err := s.WithBackupCodes(t.Context(), 2, func(func() error) (bool, error) {
		t.Fatal("prompted for another account")
		return false, nil
	}); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatal(err)
	}
	for name, revoke := range map[string]func(*Session){
		"logout":       func(s *Session) { s.cancel() },
		"disconnected": func(s *Session) { s.ready.Store(false) },
		"credential":   func(s *Session) { s.token = "second" },
		"auth session": func(s *Session) {
			if err := s.st.Apply("AUTH_SESSION_CHANGE", json.RawMessage(`{"auth_session_id_hash":"different"}`)); err != nil {
				t.Fatal(err)
			}
		},
	} {
		s := attachmentSession(t)
		saved, err := s.WithBackupCodes(t.Context(), 1, func(check func() error) (bool, error) {
			if err := check(); err != nil {
				t.Fatalf("%s: original login: %v", name, err)
			}
			revoke(s)
			return false, check()
		})
		if saved || !errors.Is(err, context.Canceled) {
			t.Errorf("%s: scope remained valid: %v", name, err)
		}
	}
}

func TestBackupCodeExportRevocation(t *testing.T) {
	const original = `{"id":"1","email":"account@example.invalid","verified":true,"mfa_enabled":true}`
	for _, change := range []string{`{"id":"1","email":null}`, `{"id":"1","verified":false}`, `{"id":"1","mfa_enabled":false}`} {
		s := attachmentSession(t)
		apply := func(update string) {
			t.Helper()
			if err := s.st.Apply("USER_UPDATE", json.RawMessage(update)); err != nil {
				t.Fatal(err)
			}
		}
		apply(original)
		_, err := s.WithBackupCodes(t.Context(), 1, func(check func() error) (bool, error) {
			apply(original)
			apply(`{"id":"2","verified":false}`)
			if err := check(); err != nil {
				t.Fatal("an echo or another user interrupted the save")
			}
			apply(change)
			apply(original)
			return false, check()
		})
		if !errors.Is(err, context.Canceled) {
			t.Errorf("a revoked export survived %s: %v", change, err)
		}
	}
}

func TestSoundAccess(t *testing.T) {
	for _, tc := range []struct {
		name, permissions string
	}{
		{"create expressions", "8796093022208"},
		{"manage expressions", "1073741824"},
		{"same account new login", "1073741824"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := attachmentSession(t)
			deny := func(context.Context, func() error) (bool, error) {
				t.Fatal("started download without access")
				return false, nil
			}
			if _, err := s.WithSound(t.Context(), 1, 10, deny); err == nil {
				t.Fatal("accepted missing expression permissions")
			}
			setRole := func(bits string) {
				t.Helper()
				if err := s.st.Apply("GUILD_ROLE_UPDATE", json.RawMessage(`{"guild_id":"10","role":{"id":"10","permissions":"`+bits+`"}}`)); err != nil {
					t.Fatal(err)
				}
			}
			setRole(tc.permissions)
			if _, err := s.WithSound(t.Context(), 2, 10, deny); !errors.Is(err, ErrNotLoggedIn) {
				t.Fatalf("wrong account: %v", err)
			}
			if _, err := s.WithSound(t.Context(), 1, 99, deny); err == nil {
				t.Fatal("accepted unknown guild")
			}
			entered := false
			_, err := s.WithSound(t.Context(), 1, 10, func(_ context.Context, check func() error) (bool, error) {
				entered = true
				if tc.name == "same account new login" {
					s.cancel()
					s.runCtx = t.Context()
				} else {
					setRole("0")
				}
				return false, check()
			})
			if !entered || err == nil {
				t.Fatalf("started = %v, recheck = %v", entered, err)
			}
		})
	}
}

func TestStageLookupBoundToLogin(t *testing.T) {
	s := attachmentSession(t)
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const first = `{"guild_id":"10","channel_id":"15","id":"7","topic":"First"}`
	const next = `{"guild_id":"10","channel_id":"15","id":"8","topic":"Second"}`
	check := func(want string) {
		t.Helper()
		raw, ok := view.Lookup(sdk.EntityStage, 15, 8)
		if string(raw) != want || ok != (want != "") {
			t.Fatalf("stage = %s, %v, want %q", raw, ok, want)
		}
		c, _ := view.ChannelInfo(15)
		if want == "" && c.StageID != 0 || want != "" && c.StageID != 8 {
			t.Fatalf("stage ID = %v for %q", c.StageID, want)
		}
	}
	apply("CHANNEL_CREATE", `{"id":"15","guild_id":"10","type":13}`)
	apply("STAGE_INSTANCE_CREATE", first)
	raw, ok := view.Lookup(sdk.EntityStage, 15, 7)
	if !ok || string(raw) != first {
		t.Fatalf("stage without Connect = %s, %t", raw, ok)
	}
	raw[0] = '!'
	if data, _ := view.Lookup(sdk.EntityStage, 15, 7); string(data) != first {
		t.Fatal("extension changed the cached stage")
	}
	apply("STAGE_INSTANCE_CREATE", next)
	apply("STAGE_INSTANCE_DELETE", first)
	check(next)
	for _, ids := range [][]snowflake.ID{{15, 7}, {11, 8}, {15}, {15, 8, 1}} {
		if data, ok := view.Lookup(sdk.EntityStage, ids...); ok || data != nil {
			t.Fatalf("stage visible with IDs %v", ids)
		}
	}
	apply("CHANNEL_UPDATE", `{"id":"15","permission_overwrites":[{"id":"10","type":0,"deny":"1024"}]}`)
	check("")
	apply("CHANNEL_UPDATE", `{"id":"15","permission_overwrites":[],"flags":512}`)
	check("")
	apply("CHANNEL_UPDATE", `{"id":"15","flags":0,"nsfw":true}`)
	check("")
	apply("USER_UPDATE", `{"id":"1","nsfw_allowed":true}`)
	check(next)
	apply("GUILD_UPDATE", `{"id":"10","geo_restricted":true}`)
	check("")
	apply("GUILD_UPDATE", `{"id":"10","geo_restricted":false}`)
	apply("STAGE_INSTANCE_DELETE", next)
	check("")
	apply("STAGE_INSTANCE_CREATE", next)
	s.ready.Store(false)
	check("")
	s.ready.Store(true)
	s.userID = "2"
	check("")
	s.userID = "1"
	check(next)
	s.cancel()
	check("")
}

func TestSoundLookupBoundToLogin(t *testing.T) {
	s := attachmentSession(t)
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const create = `{"guild_id":"10","sound_id":"7","name":"beep"}`
	check := func(want bool) {
		t.Helper()
		raw, ok := view.Lookup(sdk.EntitySound, 10, 7)
		if ok != want || ok != json.Valid(raw) {
			t.Fatalf("sound lookup = %s, %v; want visible=%v", raw, ok, want)
		}
		rows := view.GuildSounds(10)
		if want && (len(rows) != 1 || rows[0].ID != 7 || !rows[0].Available || rows[0].Volume != nil) || !want && len(rows) != 0 {
			t.Fatalf("sound listing = %+v; want visible=%v", rows, want)
		}
	}
	apply("GUILD_SOUNDBOARD_SOUND_CREATE", create)
	check(false)
	apply("GUILD_ROLE_UPDATE", `{"guild_id":"10","role":{"id":"10","permissions":"1073741824"}}`)
	check(false)
	apply("GUILD_SOUNDBOARD_SOUND_CREATE", create)
	check(true)
	if _, ok := view.Lookup(sdk.EntitySound, 7); ok {
		t.Fatal("unscoped sound lookup succeeded")
	}
	if _, ok := view.Lookup(sdk.EntitySound, 10, 7, 1); ok {
		t.Fatal("extra lookup ID ignored")
	}
	s.ready.Store(false)
	check(false)
	s.ready.Store(true)
	s.userID = "2"
	check(false)
	s.userID = "1"
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"10","data_mode":"partial"}]}`)
	check(false)
	apply("GUILD_SOUNDBOARD_SOUND_CREATE", create)
	check(true)
	s.cancel()
	check(false)
	s.st = state.New()
	s.runCtx = t.Context()
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"10","owner_id":"1"}]}`)
	check(false)
}

func TestAttachmentParent(t *testing.T) {
	for _, tc := range []struct {
		name, message string
		cached, want  bool
	}{
		{"cached", attachmentMessage, true, true},
		{"fetched", attachmentMessage, false, true},
		{"neighbor", `{"id":"9","channel_id":"12","attachments":[{"id":"14"}]}`, false, false},
		{"wrong channel", `{"id":"13","channel_id":"99","attachments":[{"id":"14"}]}`, false, false},
		{"reply", `{"id":"13","channel_id":"12","referenced_message":` + attachmentMessage + `}`, true, false},
		{"forward", `{"id":"13","channel_id":"12","message_snapshots":[{"message":` + attachmentMessage + `}]}`, false, false},
		{"not attached", `{"id":"13","channel_id":"12","attachments":[{"id":"15"}]}`, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := attachmentSession(t)
			page := json.RawMessage("[" + tc.message + "]")
			if tc.cached {
				if err := s.st.PutMessages(12, page); err != nil {
					t.Fatal(err)
				}
			} else {
				s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					if req.Method != "GET" || req.Path != "/channels/12/messages?limit=1&around=13" || req.Header.Get("Authorization") != "first" {
						t.Fatal("wrong message route or login")
					}
					return &httpx.Response{Status: 200, Body: page}, nil
				}))
			}
			saved, err := s.WithAttachment(t.Context(), 1, 12, 13, 14, func(_ context.Context, a types.Attachment, check func() error) (bool, error) {
				if !tc.want || a.ID != 14 || a.Filename != "abc" || a.Size != 3 {
					t.Fatalf("unexpected save for attachment %s (%q, %d bytes)", a.ID, a.Filename, a.Size)
				}
				return true, check()
			})
			if saved != tc.want || (err == nil) != tc.want {
				t.Fatalf("saved = %v, err = %v", saved, err)
			}
		})
	}
}

func TestAttachmentLookup(t *testing.T) {
	s := attachmentSession(t)
	page := json.RawMessage(`[{"channel_id":"12","id":"13","attachments":[{"id":"14","extra":"hidden"}],"referenced_message":{"attachments":[{"id":"15"}]}}]`)
	if err := s.st.PutMessages(12, page); err != nil {
		t.Fatal(err)
	}
	view := s.ExtensionAccess().State()
	got, ok := view.Lookup(sdk.EntityAttachment, 12, 13, 14)
	if !ok || string(got) != `{"id":"14","extra":"hidden"}` {
		t.Fatalf("attachment = %s", got)
	}
	if _, ok := view.Lookup(sdk.EntityAttachment, 12, 13, 15); ok {
		t.Fatal("returned the attachment from the reply target")
	}
	if err := s.st.Apply("MESSAGE_UPDATE", json.RawMessage(`{"channel_id":"12","id":"13","attachments":[]}`)); err != nil {
		t.Fatal(err)
	}
	if _, ok := view.Lookup(sdk.EntityAttachment, 12, 13, 14); ok {
		t.Fatal("removed attachment still in cache")
	}
}

func TestAttachmentAccess(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"view denied", "CHANNEL_UPDATE", `{"id":"11","permission_overwrites":[{"id":"1","type":1,"deny":"1024"}]}`},
		{"history denied", "CHANNEL_UPDATE", `{"id":"11","permission_overwrites":[{"id":"1","type":1,"deny":"65536"}]}`},
		{"role removed", "GUILD_ROLE_DELETE", `{"guild_id":"10","role_id":"10"}`},
		{"parent hides downloads", "CHANNEL_UPDATE", `{"id":"11","flags":32768}`},
		{"thread hides downloads", "THREAD_UPDATE", `{"id":"12","flags":32768}`},
		{"next READY", "READY", attachmentReady},
		{"message deleted", "MESSAGE_DELETE", `{"id":"13","channel_id":"12"}`},
		{"file removed", "MESSAGE_UPDATE", `{"id":"13","channel_id":"12","attachments":[]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := attachmentSession(t)
			if err := s.st.PutMessages(12, json.RawMessage("["+attachmentMessage+"]")); err != nil {
				t.Fatal(err)
			}
			_, err := s.WithAttachment(t.Context(), 1, 12, 13, 14, func(_ context.Context, _ types.Attachment, check func() error) (bool, error) {
				if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
					t.Fatal(err)
				}
				if tc.event == "CHANNEL_UPDATE" {
					if _, _, err := s.st.BeginAttachment(1, 12, 13, 14); err == nil {
						t.Fatal("started a new download while denied")
					}
					if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"11","permission_overwrites":[],"flags":0}`)); err != nil {
						t.Fatal(err)
					}
				}
				return false, check()
			})
			if !errors.Is(err, context.Canceled) {
				t.Fatalf("revoked attachment access = %v", err)
			}
		})
	}
}

func TestAttachmentLogin(t *testing.T) {
	s := attachmentSession(t)
	fail := func(context.Context, types.Attachment, func() error) (bool, error) {
		t.Fatal("called save for an unavailable attachment")
		return false, nil
	}
	if _, err := s.WithAttachment(t.Context(), 2, 12, 13, 14, fail); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("wrong account: %v", err)
	}
	if _, err := s.WithAttachment(t.Context(), 1, 15, 13, 14, fail); err == nil {
		t.Fatal("accepted an unknown channel")
	}
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		s.cancel()
		s.st, s.token, s.runCtx = state.New(), "second", t.Context()
		return &httpx.Response{Status: 200, Body: []byte("[" + attachmentMessage + "]")}, nil
	}))
	if _, err := s.WithAttachment(t.Context(), 1, 12, 13, 14, fail); !errors.Is(err, context.Canceled) {
		t.Fatalf("login changed during message lookup: %v", err)
	}
}
