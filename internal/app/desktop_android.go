package app

import (
	"context"
	"errors"
	"mime"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/sdk/snowflake"
)

func openURL(_ *application.App, url string) error { return androidhost.OpenURL(url) }

func quit(a *application.App) error {
	a.Quit()
	return androidhost.Quit()
}

var documents sync.Map

func documentKind(name string) string {
	if kind := mime.TypeByExtension(filepath.Ext(name)); kind != "" {
		return kind
	}
	return "application/octet-stream"
}

func saveDialog(_ *application.App, name, _ string) (string, error) {
	uri, err := androidhost.CreateDocument(name, documentKind(name))
	if err != nil || uri == "" {
		return "", err
	}
	return documentPath(uri, name)
}

func chooseFolder(*application.App) (string, error) { return androidhost.ChooseFolder() }

func folderName(folder string) string {
	tree, err := url.PathUnescape(path.Base(folder))
	if err != nil {
		return ""
	}
	return path.Base(tree[strings.LastIndex(tree, ":")+1:])
}

func createInFolder(folder, name string) (string, error) {
	uri, err := androidhost.CreateInFolder(folder, name, documentKind(name))
	if err != nil {
		return "", err
	}
	return documentPath(uri, name)
}

func documentPath(uri, name string) (string, error) {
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

const (
	actionTimeout = 8 * time.Second
	openTimeout   = 30 * time.Second
)

type notificationShade struct {
	inGuild func(channel string) bool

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
		Channel: s.channel(o.ID, data), Silent: o.Sound != nil && o.Sound.Silent, Data: data,
	}
	if len(o.Attachments) > 0 {
		n.Icon = o.Attachments[0].Path
	}
	return androidhost.Notify(n)
}

func (s *notificationShade) channel(id string, data map[string]string) string {
	switch data["kind"] {
	case "friend-request", "friend-accepted":
		return "friendRequests"
	case "friend-playing":
		return "social"
	case "reaction":
		return "reactions"
	case "stage", "stage-invite":
		return "stageLive"
	case "event":
		return "guildEventLive"
	case "forum":
		return "forumThreadCreated"
	}
	switch {
	case data["messageId"] == "" || strings.HasPrefix(id, releaseNoticePrefix):
		return "systemMessages"
	case s.inGuild(data["channelId"]):
		return "messages"
	default:
		return "directMessages"
	}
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

func (c *Core) inGuild(channel string) bool {
	id, err := snowflake.Parse(channel)
	if err != nil {
		return false
	}
	ch, ok := c.sess.State().Channel(id)
	return ok && !ch.IsPrivate()
}

func (c *Core) ListenAndroid() {
	shade.inGuild = c.inGuild
	c.startPush()
	androidhost.Listen(androidhost.Events{
		Link: func(url string) {
			if c.QueueDesktopLink(url) {
				c.ShowMainWindow()
			}
		},
		Notification: c.notificationTapped,
		Active:       c.appActive,
		Call:         func(action string) { c.emit(EventCallTray, action) },
		Action: func(request int, action, text string, data map[string]string) {
			go c.answerNotification(request, action, text, data)
		},
		Network:   c.sess.NetworkChanged,
		PushToken: c.push.setToken,
	})
}

func (c *Core) appActive(active bool) {
	c.sess.SetAppActive(active)
	if active {
		go c.sess.Wake("android active")
		c.push.permissionChanged()
	}
}

func (c *Core) notificationTapped(id string, data map[string]string) {
	if data["push"] == "" {
		shade.tapped(id, data)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), openTimeout)
	defer cancel()
	if err := c.openPush(ctx, data); err != nil {
		c.log.Warn("open push notification", "err", err)
	}
}

func (c *Core) answerNotification(request int, action, text string, data map[string]string) {
	ctx, cancel := context.WithTimeout(context.Background(), actionTimeout)
	defer cancel()
	err := c.runNotificationAction(ctx, action, text, data)
	if err := errors.Join(err, androidhost.EndAction(request)); err != nil {
		c.log.Warn("notification action", "action", action, "err", err)
	}
}

func (c *Core) runNotificationAction(ctx context.Context, action, text string, data map[string]string) error {
	n, ok := actionTarget(action, data)
	if !ok {
		return errUnknownAction
	}
	thread := conversationThread(n.AccountID, n.ChannelID)
	err := c.actOnNotification(ctx, action, text, n)
	switch {
	case action == actionReply && err != nil:
		failed := androidhost.Notification{
			ID: "wailscord-reply-" + thread, Thread: thread, Title: "Your reply was not sent", Body: text,
			Channel: "systemMessages", Background: true, Data: data,
		}
		return errors.Join(err, androidhost.EndReply(thread, false), androidhost.Notify(failed))
	case action == actionReply:
		return androidhost.EndReply(thread, true)
	case action == actionRead && err == nil:
		return androidhost.CancelConversation(thread)
	default:
		return err
	}
}

func (s *AppService) HostStatus() (HostStatus, error) {
	allowed, err := androidhost.NotificationsAllowed(false)
	return HostStatus{Notifications: allowed}, err
}

func (s *AppService) OpenNotificationSettings() error { return androidhost.OpenNotificationSettings() }
