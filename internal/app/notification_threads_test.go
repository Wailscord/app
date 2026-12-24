package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"maps"
	"slices"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/updates"
)

func threadedApp(t *testing.T) (*AppService, *releaseCenter) {
	t.Helper()
	app, notes := backgroundApp(t)
	app.c.desktop.notes = &threadedNotes{systemNotes: notes}
	ready := `{"user":{"id":"42"},"private_channels":[{"id":"10","type":1,"recipient_ids":["7"]},{"id":"11","type":1,"recipient_ids":["8"]}]}`
	if err := app.c.sess.State().Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	return app, notes
}

func TestReadingAChannelClearsOnlyItsNotifications(t *testing.T) {
	app, notes := threadedApp(t)
	for _, n := range []Notification{
		{AccountID: 42, ChannelID: 10, MessageID: 100, Title: "a"},
		{AccountID: 42, ChannelID: 10, MessageID: 101, Title: "a"},
		{AccountID: 42, ChannelID: 10, MessageID: 90, Kind: "reaction", Title: "a"},
		{AccountID: 42, ChannelID: 11, MessageID: 200, Kind: "reaction", Title: "b"},
	} {
		if err := app.Notify(n); err != nil {
			t.Fatal(err)
		}
	}
	got, err := app.NotifiedChannels(42)
	if want := map[string]string{"10": "101", "11": ""}; err != nil || !maps.Equal(got, want) {
		t.Fatalf("notified channels = %v, %v; want %v", got, err, want)
	}
	if other, err := app.NotifiedChannels(4); err != nil || len(other) != 0 {
		t.Fatalf("another account sees %v, %v", other, err)
	}
	if err := app.ClearNotifications(42, 10); err != nil {
		t.Fatal(err)
	}
	if left := slices.Collect(maps.Keys(notes.delivered)); !slices.Equal(left, []string{"wailscord-42-200"}) {
		t.Fatalf("notifications left = %v", left)
	}
}

func TestNotifyDoesNotAskForPermission(t *testing.T) {
	app, notes := threadedApp(t)
	notes.denied = true
	if err := app.Notify(Notification{AccountID: 42, ChannelID: 10, MessageID: 100, Title: "a"}); err != nil || len(notes.posted) != 0 {
		t.Fatalf("Notify without permission: %d posts, %v", len(notes.posted), err)
	}
}

func TestNotificationClickWaitsForTheAccount(t *testing.T) {
	c, _ := preferenceCore(t)
	app := &AppService{c: c}
	st := c.sess.State()
	message := Notification{AccountID: 42, ChannelID: 10, MessageID: 100}
	click := func(n Notification) {
		c.onNotification(notifications.NotificationResult{Response: notifications.NotificationResponse{
			ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: n.options().Data,
		}})
	}
	click(message)
	if got := app.TakeNotification(42); got != nil {
		t.Fatalf("opened %v before the account was loaded", got)
	}
	if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"42"},"private_channels":[{"id":"10","type":1}]}`)); err != nil {
		t.Fatal(err)
	}
	if got := app.TakeNotification(42); got["messageId"] != "100" {
		t.Fatalf("pending click opened %v", got)
	}
	if got := app.TakeNotification(42); got != nil {
		t.Fatalf("one click opened twice: %v", got)
	}
	click(Notification{AccountID: 42, ChannelID: 99, MessageID: 100})
	if got := app.TakeNotification(42); got != nil {
		t.Fatalf("opened a channel without access: %v", got)
	}
}

func TestNotificationActionWaitsForTheReleaseCheck(t *testing.T) {
	app, _ := threadedApp(t)
	n, ok := actionTarget(actionReply, map[string]string{"accountId": "42", "channelId": "10", "messageId": "100"})
	if !ok {
		t.Fatal("rejected a message")
	}
	core := NewCore(app.c.opts)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Millisecond)
	defer cancel()
	if err := core.actOnNotification(ctx, actionReply, "hi", n); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("reply before the release check: %v", err)
	}
	core.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged})
	if err := core.actOnNotification(t.Context(), actionReply, "hi", n); !errors.Is(err, errUpdateGate) {
		t.Fatalf("reply behind the release warning: %v", err)
	}
	core.recordUpdate(updates.Status{CheckedAt: time.Now().Add(time.Second), Level: updates.LevelNone})
	if err := core.actOnNotification(t.Context(), actionReply, "hi", n); err == nil {
		t.Fatal("replied without a login")
	}
}

func TestNotificationActionTargets(t *testing.T) {
	message := map[string]string{"accountId": "42", "channelId": "10", "messageId": "100"}
	call := map[string]string{"accountId": "42", "channelId": "10", "kind": "call"}
	for _, test := range []struct {
		action string
		data   map[string]string
		want   bool
	}{
		{actionRead, message, true},
		{actionReply, map[string]string{"accountId": "42", "channelId": "10", "messageId": "100", "kind": "reaction"}, false},
		{actionReply, map[string]string{"accountId": "42", "channelId": "10"}, false},
		{actionReply, nil, false},
		{actionDecline, call, true},
		{actionDecline, message, false},
		{actionReply, call, false},
	} {
		if _, ok := actionTarget(test.action, test.data); ok != test.want {
			t.Errorf("actionTarget(%q, %v) = %t, want %t", test.action, test.data, ok, test.want)
		}
	}
}

func TestRoundIcon(t *testing.T) {
	square := image.NewNRGBA(image.Rect(0, 0, 80, 80))
	for i := range square.Pix {
		square.Pix[i] = 0xff
	}
	var raw bytes.Buffer
	if err := png.Encode(&raw, square); err != nil {
		t.Fatal(err)
	}
	out, err := roundIcon(raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	icon, err := png.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, alpha := icon.At(0, 0).RGBA(); alpha != 0 {
		t.Error("the corner is visible")
	}
	if got := color.NRGBAModel.Convert(icon.At(40, 40)); got != (color.NRGBA{0xff, 0xff, 0xff, 0xff}) {
		t.Errorf("center = %v", got)
	}
	if _, err := roundIcon([]byte("<svg/>")); err == nil {
		t.Error("accepted an unknown format")
	}
}
