package app

import (
	"context"
	"errors"
	"mime"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/androidhost"
)

func openURL(_ *application.App, url string) error { return androidhost.OpenURL(url) }

func quit(a *application.App) error {
	a.Quit()
	return androidhost.Quit()
}

var documents sync.Map

func saveDialog(_ *application.App, name, _ string) (string, error) {
	kind := mime.TypeByExtension(filepath.Ext(name))
	if kind == "" {
		kind = "application/octet-stream"
	}
	uri, err := androidhost.CreateDocument(name, kind)
	if err != nil || uri == "" {
		return "", err
	}
	dir, err := os.MkdirTemp("", "download-*")
	if err != nil {
		return "", err
	}
	path := filepath.Join(dir, name)
	documents.Store(path, uri)
	return path, nil
}

func finishDownload(dst string, err error) error {
	uri, ok := documents.LoadAndDelete(dst)
	if !ok {
		return err
	}
	defer os.RemoveAll(filepath.Dir(dst))
	if err == nil {
		err = androidhost.WriteDocument(uri.(string), dst)
	}
	if err != nil {
		_ = androidhost.DeleteDocument(uri.(string))
	}
	return err
}

func (c *Core) startHost(context.Context) { c.restorePreferences() }

func (c *Core) loginServer(ctx context.Context) *gameRPCServer {
	server, err := startGameRPC(ctx, c)
	if err != nil {
		c.log.Warn("browser login unavailable", "err", err)
		return nil
	}
	if previous := c.gameRPC.Swap(server); previous != nil {
		if login := previous.login.Swap(nil); login != nil {
			login.cancel()
		}
	}
	context.AfterFunc(ctx, func() { c.gameRPC.CompareAndSwap(server, nil) })
	return server
}

const actionTimeout = 30 * time.Second

type notificationShade struct {
	mu      sync.Mutex
	clicked func(notifications.NotificationResult)
}

func startNotifications(context.Context, application.ServiceOptions) (notificationCenter, error) {
	return shade, nil
}

var shade = &notificationShade{}

func (s *notificationShade) CheckNotificationAuthorization() (bool, error) {
	return androidhost.NotificationsAllowed(false)
}

func (s *notificationShade) RequestNotificationAuthorization() (bool, error) {
	return androidhost.NotificationsAllowed(true)
}

func (s *notificationShade) SendNotification(o notifications.NotificationOptions) error {
	data := make(map[string]string, len(o.Data))
	for key, value := range o.Data {
		if text, ok := value.(string); ok {
			data[key] = text
		}
	}
	n := androidhost.Notification{
		ID: o.ID, Thread: o.ThreadID, Message: newestMessage(o), Title: o.Title, Conversation: o.Subtitle, Body: o.Body,
		Silent: o.Sound != nil && o.Sound.Silent, Data: data,
	}
	if len(o.Attachments) > 0 {
		n.Icon = o.Attachments[0].Path
	}
	return androidhost.Notify(n)
}

func (s *notificationShade) RemoveDeliveredNotification(id string) error {
	return androidhost.CancelNotification(id)
}

func (s *notificationShade) RemoveAllDeliveredNotifications() error {
	return androidhost.CancelNotification("")
}

func (s *notificationShade) Conversations() (map[string]string, error) {
	return androidhost.Conversations()
}

func (s *notificationShade) RemoveConversation(thread string) error {
	return androidhost.CancelConversation(thread)
}

func (s *notificationShade) OnNotificationResponse(f func(notifications.NotificationResult)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clicked = f
}

func (s *notificationShade) ServiceShutdown() error { return nil }

func (s *notificationShade) tapped(id string, data map[string]string) {
	s.mu.Lock()
	clicked := s.clicked
	s.mu.Unlock()
	if clicked == nil {
		return
	}
	info := make(map[string]any, len(data))
	for key, value := range data {
		info[key] = value
	}
	clicked(notifications.NotificationResult{Response: notifications.NotificationResponse{
		ID: id, ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: info,
	}})
}

func (c *Core) ListenAndroid() {
	androidhost.Listen(androidhost.Events{
		Link: func(url string) {
			if c.QueueDesktopLink(url) {
				c.ShowMainWindow()
			}
		},
		Notification: shade.tapped,
		Locked:       func(locked bool) { c.sess.SetPowerState(locked, false) },
		Call:         func(action string) { c.emit(EventCallTray, action) },
		Action:       c.answerNotification,
		Wake:         func() { c.sess.Wake("android wake") },
		Network: func(online bool) {
			c.sess.NetworkChanged(online)
			if online {
				c.recheckUnseen()
			}
		},
	})
}

func (c *Core) answerNotification(action, text string, data map[string]string) {
	n, ok := messageTarget(data)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), actionTimeout)
	defer cancel()
	thread := conversationThread(n.AccountID, n.ChannelID)
	err := c.actOnNotification(ctx, action, text, n)
	switch {
	case action == actionReply && err != nil:
		failed := androidhost.Notification{
			ID: "wailscord-reply-" + thread, Thread: thread, Title: "Your reply was not sent", Body: text, Silent: true, Data: data,
		}
		err = errors.Join(err, androidhost.EndReply(thread, false), androidhost.Notify(failed))
	case action == actionReply:
		err = androidhost.EndReply(thread, true)
	case err == nil:
		err = androidhost.CancelConversation(thread)
	}
	if err != nil {
		c.log.Warn("notification action", "action", action, "err", err)
	}
}

func (s *AppService) HostStatus() (HostStatus, error) {
	status, err := androidhost.ReadStatus()
	return HostStatus{Notifications: status.Notifications, BatteryExempt: status.BatteryExempt, Restricted: status.Restricted}, err
}

func (s *AppService) OpenHostSettings(page string) error { return androidhost.OpenSettings(page) }
