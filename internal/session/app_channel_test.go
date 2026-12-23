package session

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/sdk/snowflake"
)

func appChannelTestSession(t *testing.T) (*Session, ChannelActivityTarget) {
	t.Helper()
	s := channelTestSession(t)
	s.onDispatch(gateway.Dispatch{Type: "GUILD_CREATE", Data: json.RawMessage(`{"id":"300","owner_id":"20",
		"roles":[{"id":"300","permissions":"1024"}],"members":[{"user_id":"10"}],"channels":[
		{"id":"301","type":21,"application_id":"42","parent_id":"302"},{"id":"302","type":4},
		{"id":"303","type":21},{"id":"304","type":21,"application_id":"` + whiteboardApplicationID.String() + `"}]}`)})
	return s, ChannelActivityTarget{AppChannel: true, GuildID: 300, ChannelID: 301}
}

func watchTestAppChannel(t *testing.T, s *Session, target ChannelActivityTarget) context.Context {
	t.Helper()
	watch, err := s.WatchAppChannel(10, "here", 42, 12, "", target)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(watch.Close)
	ctx := watch.Context()
	if ctx.Err() != nil {
		t.Fatal("eligible room was already revoked")
	}
	return ctx
}

func voiceAppTestSession(t *testing.T) (*Session, ChannelActivityTarget) {
	t.Helper()
	s := channelTestSession(t)
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10"},"session_id":"here",
		"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[2906847044,0,8],[2779831427,1]]}}}},
		"guilds":[{"id":"100","owner_id":"20","experiments":{"assignments":[[2906847044,2]]},
		"roles":[{"id":"100","permissions":"1049600"}],"members":[{"user_id":"10"}],
		"channels":[{"id":"102","type":2,"application_id":"42","parent_id":"103"},{"id":"103","type":4}]}]}`)); err != nil {
		t.Fatal(err)
	}
	return s, ChannelActivityTarget{GuildID: 100, ChannelID: 102, VoiceCallID: "first"}
}

func joinVoiceAppCall(t *testing.T, s *Session, id string) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	s.call = &voiceCall{
		account: 10, guild: 100, channel: 102, id: id, st: s.st, session: "here", ctx: ctx, cancel: cancel,
		update: func(_ context.Context, v gateway.VoiceState) error {
			if v.GuildID != 100 || v.ChannelID != 0 {
				t.Fatalf("unexpected voice mutation: %+v", v)
			}
			return nil
		},
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"100","channel_id":"102","user_id":"10","session_id":"here"}`)})
}

func TestVoiceAppRequiresExactLocalCall(t *testing.T) {
	s, target := voiceAppTestSession(t)
	deny := func(target ChannelActivityTarget) {
		t.Helper()
		if w, err := s.WatchAppChannel(10, "here", 42, 12, "project", target); err == nil {
			w.Close()
			t.Fatal("accepted a stale or ambiguous voice app target")
		}
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"100","channel_id":"102","user_id":"10","session_id":"here"}`)})
	deny(target)
	joinVoiceAppCall(t, s, target.VoiceCallID)
	for _, bad := range []ChannelActivityTarget{
		{GuildID: 100, ChannelID: 102},
		{GuildID: 100, ChannelID: 102, AppChannel: true, VoiceCallID: "first"},
		{GuildID: 100, ChannelID: 102, BotID: 12, VoiceCallID: "first"},
		{GuildID: 100, ChannelID: 102, InstanceID: "gc:102:1", VoiceCallID: "first"},
		{GuildID: 101, ChannelID: 102, VoiceCallID: "first"},
		{GuildID: 100, ChannelID: 103, VoiceCallID: "first"},
	} {
		deny(bad)
	}
	watch := watchProject(t, s, target, "project")
	if watch.Context().Err() != nil || watch.SetRelaunchHash("page") || watch.TakeRelaunchHash() != "" {
		t.Fatal("voice frame was revoked or gained relaunch authority")
	}
	if err := s.LeaveVoice("first"); err != nil || watch.Context().Err() == nil {
		t.Fatal("guest survived local leave while the gateway still reported membership")
	}
	joinVoiceAppCall(t, s, "second")
	deny(target)
	target.VoiceCallID = "second"
	next := watchTestAppChannel(t, s, target)
	watch.Close()
	if watch.Context().Err() == nil || next.Err() != nil {
		t.Fatal("guest crossed call lifetimes")
	}
}

func TestVoiceAppRejectsLegacyJoin(t *testing.T) {
	s := channelTestSession(t)
	joinVoiceAppCall(t, s, "first")
	target := ChannelActivityTarget{GuildID: 100, ChannelID: 102, VoiceCallID: "first"}
	if _, err := s.JoinChannelActivity(t.Context(), 10, "here", 42, target, func(context.Context) error {
		t.Fatal("voice frame requested a legacy activity ticket")
		return nil
	}); err == nil {
		t.Fatal("voice frame joined a shared activity")
	}
}

func TestVoiceAppGatewayRevocation(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"session switched", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":"102","session_id":"other"}`},
		{"left", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":null}`},
		{"unassigned", "CHANNEL_UPDATE", `{"id":"102","application_id":null}`},
		{"reassigned", "CHANNEL_UPDATE", `{"id":"102","application_id":"43"}`},
		{"stage", "CHANNEL_UPDATE", `{"id":"102","type":13}`},
		{"gated parent", "CHANNEL_UPDATE", `{"id":"103","nsfw":true}`},
		{"connect denied", "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[{"id":"10","type":1,"deny":"1048576"}]}`},
		{"view denied", "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[{"id":"10","type":1,"deny":"1024"}]}`},
		{"blocked app", "RELATIONSHIP_ADD", `{"id":"42","type":2}`},
		{"ignored bot", "RELATIONSHIP_UPDATE", `{"id":"12","user_ignored":true}`},
		{"guest", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"10"},"flags":16}`},
		{"pending", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"10"},"pending":true}`},
		{"employee only", "GUILD_UPDATE", `{"id":"100","features":["INTERNAL_EMPLOYEE_ONLY"]}`},
		{"rollout lost", "GUILD_CREATE", `{"id":"100","data_mode":"partial","experiments":{"assignments":[[2906847044,0]]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, target := voiceAppTestSession(t)
			joinVoiceAppCall(t, s, target.VoiceCallID)
			ctx := watchTestAppChannel(t, s, target)
			s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
			if ctx.Err() == nil {
				t.Fatal("guest survived loss of access")
			}
			if w, err := s.WatchAppChannel(10, "here", 42, 12, "", target); err == nil {
				w.Close()
				t.Fatal("reopened inaccessible voice app")
			}
		})
	}
}

func TestVoiceAppReadyReplacement(t *testing.T) {
	s, target := voiceAppTestSession(t)
	joinVoiceAppCall(t, s, target.VoiceCallID)
	ctx := watchTestAppChannel(t, s, target)
	s.beginEmbeddedActivityReady(json.RawMessage(channelReady))
	if ctx.Err() == nil {
		t.Fatal("watch outlived its READY while the call remained live")
	}
}

func TestMainActivitySourceIsNotMembership(t *testing.T) {
	s := channelTestSession(t)
	source := ChannelActivityTarget{GuildSource: true, GuildID: 100, ChannelID: 101}
	watch := watchProject(t, s, source, "project")
	if watch.SetRelaunchHash("#private") || watch.TakeRelaunchHash() != "" {
		t.Fatal("launch source was treated as an assigned project")
	}
	if _, err := s.JoinChannelActivity(t.Context(), 10, "here", 42, source, func(context.Context) error {
		t.Fatal("standalone launch attempted to join a game")
		return nil
	}); err == nil {
		t.Fatal("accepted a source as an instance")
	}
	for _, target := range []ChannelActivityTarget{
		{ChannelID: 201}, {GuildID: 99, ChannelID: 101}, {GuildID: 100, ChannelID: 101, AppChannel: true},
		{GuildID: 100, ChannelID: 102, VoiceCallID: "local"}, {GuildID: 100, ChannelID: 101, BotID: 12},
		{GuildID: 100, ChannelID: 101, InstanceID: "gc:101:1"},
	} {
		target.GuildSource = true
		if w, err := s.WatchAppChannel(10, "here", 42, 12, "", target); err == nil {
			w.Close()
			t.Fatalf("accepted unrelated source: %+v", target)
		}
	}
	voice := watchTestAppChannel(t, s, ChannelActivityTarget{GuildSource: true, GuildID: 100, ChannelID: 102})
	if _, ok := s.st.ActivityChannel(10, 100, 102, 0, "here"); ok {
		t.Fatal("source created a voice membership")
	}
	activityUpdate(s, channelWithSelf())
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_DELETE", Data: json.RawMessage(`{"id":"101"}`)})
	if watch.Context().Err() == nil || voice.Err() != nil {
		t.Fatal("source revocation was not scoped to the correct channel")
	}
}

func TestMainActivitySourceRevocation(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"cannot view", "CHANNEL_UPDATE", `{"id":"301","permission_overwrites":[{"id":"10","type":1,"deny":"1024"}]}`},
		{"cannot play", "CHANNEL_UPDATE", `{"id":"301","permission_overwrites":[{"id":"10","type":1,"deny":"549755813888"}]}`},
		{"cannot connect", "CHANNEL_UPDATE", `{"id":"301","permission_overwrites":[{"id":"10","type":1,"deny":"1048576"}]}`},
		{"parent restricted", "CHANNEL_UPDATE", `{"id":"302","nsfw":true}`},
		{"unsupported channel", "CHANNEL_UPDATE", `{"id":"301","type":13}`},
		{"blocked app", "RELATIONSHIP_ADD", `{"id":"42","type":2}`},
		{"ignored bot", "RELATIONSHIP_UPDATE", `{"id":"12","user_ignored":true}`},
		{"guest", "GUILD_MEMBER_UPDATE", `{"guild_id":"300","user":{"id":"10"},"flags":16}`},
		{"not a member", "GUILD_MEMBER_REMOVE", `{"guild_id":"300","user":{"id":"10"}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := channelTestSession(t)
			s.onDispatch(gateway.Dispatch{Type: "GUILD_CREATE", Data: json.RawMessage(`{"id":"300","owner_id":"20",
				"roles":[{"id":"300","permissions":"549756863488"}],"members":[{"user_id":"10"}],"channels":[
				{"id":"301","type":2,"parent_id":"302"},{"id":"302","type":4}]}`)})
			source := ChannelActivityTarget{GuildSource: true, GuildID: 300, ChannelID: 301}
			ctx := watchTestAppChannel(t, s, source)
			s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
			if ctx.Err() == nil {
				t.Fatal("standalone game kept its source")
			}
			if w, err := s.WatchAppChannel(10, "here", 42, 12, "", source); err == nil {
				w.Close()
				t.Fatal("reopened an ineligible source")
			}
		})
	}
}

func TestAppChannelRequiresBoundTarget(t *testing.T) {
	s, target := appChannelTestSession(t)
	for _, tc := range []struct {
		account snowflake.ID
		session string
		app     snowflake.ID
		target  ChannelActivityTarget
	}{
		{0, "here", 42, target}, {11, "here", 42, target}, {10, "", 42, target}, {10, "away", 42, target},
		{10, "here", 0, target}, {10, "here", 43, target},
		{10, "here", 42, ChannelActivityTarget{GuildID: 300, ChannelID: 301}},
		{10, "here", 42, ChannelActivityTarget{AppChannel: true, GuildID: 300, ChannelID: 301, BotID: 12}},
		{10, "here", 42, ChannelActivityTarget{AppChannel: true, GuildID: 300, ChannelID: 301, InstanceID: "gc:301:1"}},
		{10, "here", 42, ChannelActivityTarget{AppChannel: true, ChannelID: 301}},
		{10, "here", 42, ChannelActivityTarget{AppChannel: true, GuildID: 100, ChannelID: 301}},
		{10, "here", 42, ChannelActivityTarget{AppChannel: true, GuildID: 300, ChannelID: 303}},
		{10, "here", whiteboardApplicationID, ChannelActivityTarget{AppChannel: true, GuildID: 300, ChannelID: 304}},
	} {
		if watch, err := s.WatchAppChannel(tc.account, tc.session, tc.app, 12, "", tc.target); err == nil {
			watch.Close()
			t.Fatalf("accepted unauthorized app room: %+v", tc)
		}
	}
}

func TestAppChannelIndependentOfLegacyMembership(t *testing.T) {
	s, target := appChannelTestSession(t)
	first, err := s.WatchAppChannel(10, "here", 42, 0, "", target)
	if err != nil {
		t.Fatal(err)
	}
	second := watchTestAppChannel(t, s, target)
	first.Close()
	first.Close()
	activityUpdate(s, channelWithSelf())
	s.onDispatch(gateway.Dispatch{Type: "GUILD_UPDATE", Data: json.RawMessage(`{"id":"300","owner_id":"10"}`)})
	if first.Context().Err() == nil || second.Err() != nil {
		t.Fatal("cleanup or a legacy activity affected another host")
	}
	if _, ok := s.st.ActivityChannel(10, 300, 301, 0, "here"); ok {
		t.Fatal("app room became a legacy activity destination for the owner")
	}
	legacy := ChannelActivityTarget{AppChannel: true, GuildID: 100, ChannelID: 101}
	if _, err := s.JoinChannelActivity(t.Context(), 10, "here", 43, legacy, func(context.Context) error {
		t.Fatal("requested a legacy ticket for an app room")
		return nil
	}); err == nil {
		t.Fatal("legacy join accepted the app-room tag")
	}
}

func watchProject(t *testing.T, s *Session, target ChannelActivityTarget, project string) *AppChannelWatch {
	t.Helper()
	watch, err := s.WatchAppChannel(10, "here", 42, 12, project, target)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(watch.Close)
	return watch
}

func TestAppChannelRelaunchPosition(t *testing.T) {
	s, target := appChannelTestSession(t)
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(`{"id":"303","application_id":"42"}`)})
	other := target
	other.ChannelID = 303
	first := watchProject(t, s, target, "alpha")
	if !first.SetRelaunchHash("first") || !first.SetRelaunchHash("page/a%2Fb?turn=4") {
		t.Fatal("could not replace position")
	}
	first.Close()
	if first.SetRelaunchHash("late") || first.TakeRelaunchHash() != "" {
		t.Fatal("closed guest kept access")
	}
	second := watchProject(t, s, other, "alpha")
	if second.TakeRelaunchHash() != "" || !second.SetRelaunchHash("other") {
		t.Fatal("position crossed channels")
	}
	second.Close()
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(`{"id":"301","name":"renamed"}`)})
	next := watchProject(t, s, target, "alpha")
	if next.TakeRelaunchHash() != "page/a%2Fb?turn=4" || next.TakeRelaunchHash() != "" {
		t.Fatal("latest position should be available exactly once")
	}
	if !next.SetRelaunchHash("page") || !next.SetRelaunchHash("") {
		t.Fatal("could not clear the position")
	}
	next.Close()
	if watchProject(t, s, target, "alpha").TakeRelaunchHash() != "" || watchProject(t, s, other, "alpha").TakeRelaunchHash() != "other" {
		t.Fatal("clearing one room affected another")
	}
}

func TestAppChannelRelaunchProjectReplacement(t *testing.T) {
	s, target := appChannelTestSession(t)
	first := watchProject(t, s, target, "alpha")
	if !first.SetRelaunchHash("level/8") {
		t.Fatal("could not save position")
	}
	first.Close()
	for _, project := range []string{"beta", "alpha", ""} {
		next := watchProject(t, s, target, project)
		if next.TakeRelaunchHash() != "" || project == "" && next.SetRelaunchHash("non-project") {
			t.Fatal("position survived a change of project")
		}
		next.Close()
	}
}

func TestAppChannelRelaunchAfterAccessRestored(t *testing.T) {
	for _, tc := range []struct{ name, loss, restore string }{
		{"assignment", `{"id":"301","application_id":"51"}`, `{"id":"301","application_id":"42"}`},
		{"visibility", `{"id":"301","permission_overwrites":[{"id":"10","type":1,"deny":"1024"}]}`, `{"id":"301","permission_overwrites":[]}`},
		{"category", `{"id":"302","nsfw":true}`, `{"id":"302","nsfw":false}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, target := appChannelTestSession(t)
			first := watchProject(t, s, target, "alpha")
			if !first.SetRelaunchHash("level/8") {
				t.Fatal("could not save position")
			}
			first.Close()
			for _, data := range []string{tc.loss, tc.restore} {
				s.onDispatch(gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(data)})
			}
			if watchProject(t, s, target, "alpha").TakeRelaunchHash() != "" {
				t.Fatal("restoring access revived a retired position")
			}
		})
	}
}

func TestAppChannelGatewayRevocation(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"switched app", "CHANNEL_UPDATE", `{"id":"301","application_id":"43"}`},
		{"unbound", "CHANNEL_UPDATE", `{"id":"301","application_id":null}`},
		{"text channel", "CHANNEL_UPDATE", `{"id":"301","type":0}`},
		{"deleted", "CHANNEL_DELETE", `{"id":"301"}`},
		{"spoiler", "CHANNEL_UPDATE", `{"id":"301","flags":2097152}`},
		{"gated parent", "CHANNEL_UPDATE", `{"id":"302","nsfw":true}`},
		{"missing parent", "CHANNEL_DELETE", `{"id":"302"}`},
		{"view denied", "CHANNEL_UPDATE", `{"id":"301","permission_overwrites":[{"id":"10","type":1,"deny":"1024"}]}`},
		{"role revoked", "GUILD_ROLE_DELETE", `{"guild_id":"300","role_id":"300"}`},
		{"blocked application", "RELATIONSHIP_ADD", `{"id":"42","type":2}`},
		{"ignored application", "RELATIONSHIP_UPDATE", `{"id":"42","user_ignored":true}`},
		{"blocked bot", "RELATIONSHIP_ADD", `{"id":"12","type":2}`},
		{"ignored bot", "RELATIONSHIP_UPDATE", `{"id":"12","user_ignored":true}`},
		{"missing member", "GUILD_MEMBER_REMOVE", `{"guild_id":"300","user":{"id":"10"}}`},
		{"pending", "GUILD_MEMBER_UPDATE", `{"guild_id":"300","user":{"id":"10"},"pending":true}`},
		{"guest", "GUILD_MEMBER_UPDATE", `{"guild_id":"300","user":{"id":"10"},"flags":16}`},
		{"lurking", "GUILD_UPDATE", `{"id":"300","joined_at":null}`},
		{"unavailable", "GUILD_DELETE", `{"id":"300","unavailable":true}`},
		{"removed guild", "GUILD_DELETE", `{"id":"300"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, target := appChannelTestSession(t)
			ctx := watchTestAppChannel(t, s, target)
			s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
			if ctx.Err() == nil {
				t.Fatal("host survived loss of access")
			}
			if watch, err := s.WatchAppChannel(10, "here", 42, 12, "", target); err == nil {
				watch.Close()
				t.Fatal("reopened inaccessible room")
			}
		})
	}
}

func TestAppChannelLossAndImmediateRestore(t *testing.T) {
	s, target := appChannelTestSession(t)
	ctx := watchTestAppChannel(t, s, target)
	loss := gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(`{"id":"301","nsfw":true}`)}
	s.bus.Publish(TopicDispatchPrefix+loss.Type, loss)
	if ctx.Err() != nil {
		t.Fatal("public event revoked private authority")
	}
	s.onDispatch(loss)
	s.onDispatch(gateway.Dispatch{Type: loss.Type, Data: json.RawMessage(`{"id":"301","nsfw":false}`)})
	watchTestAppChannel(t, s, target)
	if ctx.Err() == nil {
		t.Fatal("restoration revived the old host")
	}
}

func TestAppChannelSessionRetirement(t *testing.T) {
	for _, tc := range []struct {
		name   string
		retire func(*Session)
	}{
		{"replacement READY", func(s *Session) { s.beginEmbeddedActivityReady(json.RawMessage(channelReady)) }},
		{"changed account", func(s *Session) {
			s.onDispatch(gateway.Dispatch{Type: "USER_UPDATE", Data: json.RawMessage(`{"id":"11"}`)})
		}},
		{"changed auth", func(s *Session) {
			s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{}`)})
		}},
		{"disconnected", func(s *Session) { s.onState(gateway.StateChange{State: gateway.StateDisconnected}) }},
		{"stopped", (*Session).Stop},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, target := appChannelTestSession(t)
			watch := watchProject(t, s, target, "alpha")
			if !watch.SetRelaunchHash("level/8") {
				t.Fatal("could not save position")
			}
			tc.retire(s)
			if watch.Context().Err() == nil || watch.SetRelaunchHash("late") || watch.TakeRelaunchHash() != "" {
				t.Fatal("host survived retirement of the authorizing session")
			}
			if tc.name == "replacement READY" || tc.name == "changed auth" {
				if watchProject(t, s, target, "alpha").TakeRelaunchHash() != "" {
					t.Fatal("new session inherited the previous position")
				}
			}
		})
	}
}
