package app

import (
	"encoding/json"
	"maps"
	"runtime"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/dock"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestCallAttentionLifecycle(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	c := NewCore(Options{Bus: b, Session: sess})
	app := AppService{c: c}
	connection := func(status string) {
		b.Publish(session.TopicConnection, session.ConnectionEvent{State: status})
	}
	dispatch := func(event, data string) {
		t.Helper()
		d := gateway.Dispatch{Type: event, Data: json.RawMessage(data)}
		if err := sess.State().Apply(event, d.Data); err != nil {
			t.Fatal(err)
		}
		b.Publish(session.TopicDispatchPrefix+event, d)
	}

	starts, stops := 0, 0
	flush := func(wantStarts, wantStops int) {
		t.Helper()
		c.applyCallAttention(func() func() {
			starts++
			return func() { stops++ }
		})
		if starts != wantStarts || stops != wantStops {
			t.Fatalf("attention requests/cancellations = %d/%d, want %d/%d", starts, stops, wantStarts, wantStops)
		}
	}

	dispatch("READY", `{"user":{"id":"1"},"private_channels":[{"id":"20","type":1,"recipient_ids":["2"]},{"id":"21","type":3,"recipient_ids":["2","3"]}]}`)
	connection("ready")
	dispatch("CALL_CREATE", `{"channel_id":"20","message_id":"30","ringing":["1"]}`)
	app.SetFocused(true)
	app.SetCallAttention(1, 20, 30)
	app.SetFocused(false)
	app.SetCallAttention(2, 20, 30)
	flush(0, 0)

	app.SetCallAttention(1, 20, 30)
	flush(1, 0)
	app.SetCallAttention(1, 20, 30)
	app.SetCallAttention(2, 0, 0)
	app.SetCallAttention(1, 21, 0)
	flush(1, 0)
	app.SetFocused(true)
	flush(1, 1)
	app.SetFocused(false)
	flush(1, 1)

	app.SetCallAttention(1, 20, 30)
	dispatch("CALL_UPDATE", `{"channel_id":"20","message_id":"31","ringing":["1"]}`)
	app.SetCallAttention(1, 20, 30)
	flush(1, 1)
	app.SetCallAttention(1, 20, 31)
	flush(2, 1)
	dispatch("CALL_UPDATE", `{"channel_id":"20","ringing":[]}`)
	dispatch("CALL_UPDATE", `{"channel_id":"20","ringing":["1"]}`)
	flush(2, 2)

	dispatch("CALL_CREATE", `{"channel_id":"21","ongoing_rings":{"1":{}}}`)
	app.SetCallAttention(1, 21, 0)
	flush(3, 2)
	app.SetCallAttention(1, 0, 0)
	flush(3, 3)
	app.SetCallAttention(1, 21, 0)
	flush(4, 3)
	connection("disconnected")
	app.SetCallAttention(1, 21, 0)
	flush(4, 4)
	connection("resumed")
	flush(4, 4)
	app.SetCallAttention(1, 21, 0)
	flush(5, 4)
	connection("logged-out")
	flush(5, 5)

	dispatch("READY", `{"user":{"id":"2"},"private_channels":[{"id":"20","type":1,"recipient_ids":["1"]}]}`)
	connection("ready")
	dispatch("CALL_CREATE", `{"channel_id":"20","message_id":"32","ringing":["2"]}`)
	app.SetCallAttention(1, 20, 32)
	flush(5, 5)
	app.SetCallAttention(2, 20, 32)
	app.SetCallAttention(1, 0, 0)
	flush(6, 5)
	c.desktop.dock = dock.New()
	if err := app.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	connection("ready")
	app.SetCallAttention(2, 20, 32)
	flush(6, 6)
}

func TestCallAttentionRejectsIneligibleRings(t *testing.T) {
	st := state.New()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"100","channels":[{"id":"10","type":2}]}],
		"private_channels":[{"id":"20","type":1},{"id":"21","type":1,"is_message_request":true},
		{"id":"22","type":1,"flags":32},{"id":"23","type":3},{"id":"24","type":3}]}`)
	apply("CALL_CREATE", `{"channel_id":"10","ringing":["1"]}`)
	apply("CALL_CREATE", `{"channel_id":"20","ringing":["2"]}`)
	apply("CALL_CREATE", `{"channel_id":"21","ringing":["1"]}`)
	apply("CALL_CREATE", `{"channel_id":"22","ringing":["1"]}`)
	apply("CALL_UPDATE", `{"channel_id":"23","ringing":["1"],"unavailable":true}`)
	apply("CALL_CREATE", `{"channel_id":"24","ringing":["1"],"voice_states":[{"user_id":"1","channel_id":"24"}]}`)
	apply("CALL_CREATE", `{"channel_id":"99","ringing":["1"]}`)
	for _, channel := range []snowflake.ID{10, 20, 21, 22, 23, 24, 99} {
		if _, ok := st.IncomingCall(1, channel); ok {
			t.Errorf("accepted ineligible call in channel %s", channel)
		}
	}
}

func TestUnbundledMacStillShowsReleaseWarning(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("Notification Center requires an app bundle on macOS")
	}
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: b, Session: sess})
	app := AppService{c: core}
	if err := app.ServiceStartup(t.Context(), application.ServiceOptions{}); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := app.ServiceShutdown(); err != nil {
			t.Error(err)
		}
	}()
	core.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged})
	info, err := app.Boot(t.Context())
	if err != nil || info.Stage != StageUpdateGate || info.DesktopNotifications {
		t.Fatalf("boot outside an app bundle = %+v, %v", info, err)
	}
}

func TestNotificationClickRechecksChannelAccess(t *testing.T) {
	st := state.New()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"100","properties":{"owner_id":"2"},
		"roles":[{"id":"100","permissions":"1024"}],"channels":[{"id":"110","type":0}],
		"threads":[{"id":"111","parent_id":"110","type":11}]}],"private_channels":[{"id":"200","type":1,"recipient_ids":["3"]}]}`)
	var n Notification
	if err := json.Unmarshal([]byte(`{"accountId":"1","channelId":"111","messageId":"1324658971324658971"}`), &n); err != nil {
		t.Fatal(err)
	}
	click := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: n.options().Data}
	if click.UserInfo["messageId"] != "1324658971324658971" || notificationClick(st, click) == nil {
		t.Fatal("live message in a view-only thread did not reach its recipient")
	}
	apply("CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[{"id":"1","type":1,"deny":"1024","allow":"0"}]}`)
	if notificationClick(st, click) != nil {
		t.Fatal("thread click survived loss of parent access")
	}
	n.ChannelID = 200
	click.UserInfo = n.options().Data
	if notificationClick(st, click) == nil {
		t.Fatal("own DM was rejected")
	}
	for _, update := range []string{
		`{"id":"200","is_message_request":true}`,
		`{"id":"200","is_message_request":false,"is_spam":true}`,
		`{"id":"200","is_spam":false,"flags":32}`,
	} {
		apply("CHANNEL_UPDATE", update)
		if notificationClick(st, click) != nil {
			t.Fatalf("notification still opened a filtered DM after %s", update)
		}
	}
	apply("CHANNEL_UPDATE", `{"id":"200","flags":2}`)
	if notificationClick(st, click) == nil {
		t.Fatal("notification did not reopen an accepted DM")
	}
	apply("CHANNEL_DELETE", `{"id":"200"}`)
	if notificationClick(st, click) != nil {
		t.Fatal("closed DM was reopened")
	}
	apply("READY", `{"user":{"id":"3"},"private_channels":[{"id":"200","type":1,"recipient_ids":["1"]}]}`)
	if notificationClick(st, click) != nil {
		t.Fatal("the other recipient opened the original account's notification")
	}
}

func TestNotificationResourceTargets(t *testing.T) {
	app, notes := backgroundApp(t)
	st := app.c.sess.State()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"42"},"session_id":"here"}`)
	apply("GUILD_CREATE", `{"id":"100","owner_id":"42","channels":[{"id":"110","type":13},{"id":"120","type":2}],
		"stage_instances":[{"id":"200","guild_id":"100","channel_id":"110","topic":"Reading"}],
		"guild_scheduled_events":[
			{"id":"200","guild_id":"100","channel_id":"120","entity_type":2,"status":2,"name":"Discussion"},
			{"id":"201","guild_id":"100","channel_id":null,"entity_type":3,"status":2,"name":"Meetup"}]}`)
	message := Notification{AccountID: 42, ChannelID: 110, MessageID: 200}.options()
	if message.ID != "wailscord-42-200" || !maps.Equal(message.Data, map[string]any{
		"accountId": "42", "channelId": "110", "messageId": "200", "kind": "",
	}) {
		t.Fatalf("message target = %s, %v", message.ID, message.Data)
	}
	seen := map[string]bool{message.ID: true}
	for i, tc := range []struct {
		kind     string
		channel  snowflake.ID
		resource snowflake.ID
		want     map[string]any
	}{
		{"stage", 110, 200, map[string]any{"kind": "stage", "accountId": "42", "guildId": "100", "channelId": "110", "resourceId": "200"}},
		{"event", 120, 200, map[string]any{"kind": "event", "accountId": "42", "guildId": "100", "channelId": "120", "resourceId": "200"}},
		{"event", 0, 201, map[string]any{"kind": "event", "accountId": "42", "guildId": "100", "resourceId": "201"}},
		{"stage-invite", 110, 200, map[string]any{"kind": "stage-invite", "accountId": "42", "guildId": "100", "channelId": "110", "resourceId": "200"}},
	} {
		n := Notification{Kind: tc.kind, AccountID: 42, GuildID: 100, ChannelID: tc.channel, ResourceID: tc.resource}
		if tc.kind == "stage-invite" {
			if err := app.Notify(n); err != nil || len(notes.posted) != i {
				t.Fatalf("invite without a voice session: posts %d, err %v", len(notes.posted), err)
			}
			apply("VOICE_STATE_UPDATE", `{"user_id":"42","guild_id":"100","channel_id":"110","session_id":"here",
				"suppress":false,"request_to_speak_timestamp":"2026-05-01T00:00:00Z"}`)
		}
		if err := app.Notify(n); err != nil || len(notes.posted) != i+1 {
			t.Fatalf("Notify(%+v): posts %d, err %v", n, len(notes.posted), err)
		}
		o := notes.posted[i]
		if seen[o.ID] || !maps.Equal(o.Data, tc.want) {
			t.Fatalf("Notify(%+v) target = %s, %v", n, o.ID, o.Data)
		}
		seen[o.ID] = true
		click := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: maps.Clone(o.Data)}
		click.UserInfo["connect"] = true
		click.UserInfo["messageId"] = "300"
		if got := notificationClick(st, click); !maps.Equal(got, tc.want) {
			t.Fatalf("navigation = %v, want %v", got, tc.want)
		}
		for key, bad := range map[string]any{"accountId": "43", "guildId": "101", "channelId": "0", "resourceId": 200} {
			click.UserInfo = maps.Clone(o.Data)
			click.UserInfo[key] = bad
			if got := notificationClick(st, click); got != nil {
				t.Errorf("opened %v with invalid %s", got, key)
			}
		}
	}
	apply("GUILD_DELETE", `{"id":"100","unavailable":true}`)
	for _, o := range notes.posted {
		click := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: o.Data}
		if got := notificationClick(st, click); got != nil {
			t.Errorf("opened unavailable guild: %v", got)
		}
	}
}

func TestNotificationResourceAccessDuringDelivery(t *testing.T) {
	app, notes := backgroundApp(t)
	apply := func(event, data string) {
		t.Helper()
		if err := app.c.sess.State().Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("GUILD_CREATE", `{"id":"100","owner_id":"2","roles":[{"id":"100","permissions":"1049600"}],
		"channels":[{"id":"110","type":13}],"stage_instances":[{"id":"200","guild_id":"100","channel_id":"110","topic":"Reading"}],
		"guild_scheduled_events":[{"id":"201","guild_id":"100","channel_id":null,"status":2,"entity_type":3,"name":"Meetup"}]}`)
	notes.duringCheck = func() {
		apply("CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[{"id":"42","type":1,"allow":"0","deny":"1024"}]}`)
	}
	stage := Notification{Kind: "stage", AccountID: 42, GuildID: 100, ChannelID: 110, ResourceID: 200}
	if !stage.allowed(app.c.sess.State()) {
		t.Fatal("live stage inaccessible before revocation")
	}
	if err := app.Notify(stage); err != nil || len(notes.posted) != 0 {
		t.Fatalf("stage after losing access: posts %d, err %v", len(notes.posted), err)
	}
	notes.duringCheck = nil
	notes.duringSend = func() { apply("GUILD_DELETE", `{"id":"100","unavailable":true}`) }
	event := Notification{Kind: "event", AccountID: 42, GuildID: 100, ResourceID: 201}
	if err := app.Notify(event); err != nil || len(notes.posted) != 1 || len(notes.delivered) != 0 {
		t.Fatalf("event after guild outage: posts %d, remaining %d, err %v", len(notes.posted), len(notes.delivered), err)
	}
}

func TestReactionNotificationLosesHistory(t *testing.T) {
	app, notes := backgroundApp(t)
	st := app.c.sess.State()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("GUILD_CREATE", `{"id":"100","owner_id":"2","roles":[{"id":"100","permissions":"66560"}],
		"channels":[{"id":"110","type":0}],"threads":[{"id":"111","parent_id":"110","type":11}]}`)
	revoke := func() {
		apply("CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[{"id":"42","type":1,"allow":"0","deny":"65536"}]}`)
	}
	restore := func() { apply("CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[]}`) }
	n := Notification{AccountID: 42, ChannelID: 111, MessageID: 200, Kind: "reaction", Body: "Reacted to your message"}
	notes.duringCheck = revoke
	if err := app.Notify(n); err != nil || len(notes.posted) != 0 {
		t.Fatalf("reaction after authorization: posts %d, err %v", len(notes.posted), err)
	}
	restore()
	notes.duringCheck = nil
	notes.duringSend = revoke
	if err := app.Notify(n); err != nil || len(notes.posted) != 1 || len(notes.delivered) != 0 {
		t.Fatalf("reaction during delivery: posts %d, remaining %d, err %v", len(notes.posted), len(notes.delivered), err)
	}
	click := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: notes.posted[0].Data}
	if notificationClick(st, click) != nil {
		t.Fatal("reaction click opened a thread without history access")
	}
	restore()
	if notificationClick(st, click) == nil {
		t.Fatal("reaction click rejected after history access returned")
	}
}

func TestRestrictedHoursNotificationAccountBoundary(t *testing.T) {
	app, notes := backgroundApp(t)
	st := app.c.sess.State()
	n := Notification{Kind: "restricted-hours", AccountID: 42, Title: "Downtime starts in 15 minutes"}
	if err := app.Notify(n); err != nil || len(notes.posted) != 1 {
		t.Fatalf("Notify: posts %d, err %v", len(notes.posted), err)
	}
	options := notes.posted[0]
	want := map[string]any{"kind": "restricted-hours", "accountId": "42"}
	if options.ID != "wailscord-42-restricted-hours" || !maps.Equal(options.Data, want) {
		t.Fatalf("downtime notification target = %s, %v", options.ID, options.Data)
	}
	response := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: options.Data}
	if got := notificationClick(st, response); !maps.Equal(got, want) {
		t.Fatalf("downtime click = %v, want %v", got, want)
	}
	if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"43"}}`)); err != nil {
		t.Fatal(err)
	}
	if got := notificationClick(st, response); got != nil {
		t.Fatalf("previous account downtime click = %v", got)
	}
	if err := app.Notify(n); err != nil || len(notes.posted) != 1 {
		t.Fatalf("previous account notification: posts %d, err %v", len(notes.posted), err)
	}
	n.AccountID = 43
	notes.duringCheck = func() {
		if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"44"}}`)); err != nil {
			t.Fatal(err)
		}
	}
	if err := app.Notify(n); err != nil || len(notes.posted) != 1 {
		t.Fatalf("account replacement during authorization: posts %d, err %v", len(notes.posted), err)
	}
}

func TestNotificationIgnoresDismissalsAndMalformedTargets(t *testing.T) {
	st := state.New()
	if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"private_channels":[{"id":"20","type":1}]}`)); err != nil {
		t.Fatal(err)
	}
	n := Notification{AccountID: 1, ChannelID: 20, MessageID: 30}
	response := notifications.NotificationResponse{ActionIdentifier: "dismiss", UserInfo: n.options().Data}
	if notificationClick(st, response) != nil {
		t.Fatal("dismissal navigated to the conversation")
	}
	response.ActionIdentifier = notifications.DefaultActionIdentifier
	for _, invalid := range []any{nil, 30, "0", "../../settings", "18446744073709551616"} {
		response.UserInfo["messageId"] = invalid
		if notificationClick(st, response) != nil {
			t.Errorf("accepted invalid message ID %v", invalid)
		}
	}
}

func TestFriendNotificationFollowsRelationship(t *testing.T) {
	app, notes := backgroundApp(t)
	st := app.c.sess.State()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	request := Notification{Kind: "friend-request", AccountID: 42, ResourceID: 7, Title: "sam"}
	if err := app.Notify(request); err != nil || len(notes.posted) != 0 {
		t.Fatalf("notified without a request: %d, %v", len(notes.posted), err)
	}
	apply("RELATIONSHIP_ADD", `{"id":"7","type":3,"user":{"id":"7","username":"sam"}}`)
	if err := app.Notify(request); err != nil || len(notes.posted) != 1 {
		t.Fatalf("Notify: posts %d, err %v", len(notes.posted), err)
	}
	response := notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: notes.posted[0].Data}
	want := map[string]any{"kind": "friend-request", "accountId": "42", "resourceId": "7"}
	if got := notificationClick(st, response); !maps.Equal(got, want) {
		t.Fatalf("click = %v, want %v", got, want)
	}
	apply("RELATIONSHIP_REMOVE", `{"id":"7","type":3}`)
	if got := notificationClick(st, response); got != nil {
		t.Fatalf("withdrawn request still opens %v", got)
	}
}
