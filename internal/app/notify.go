package app

import (
	"context"
	"errors"
	"runtime"
	"strconv"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/dock"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const MainWindow = "main"

const EventNavigate = "app:navigate"

type Notification struct {
	Kind         string       `json:"kind,omitempty"`
	Title        string       `json:"title"`
	Body         string       `json:"body"`
	Flash        bool         `json:"flash"`
	Silent       bool         `json:"silent,omitempty"`
	Conversation string       `json:"conversation,omitempty"`
	Icon         string       `json:"icon,omitempty"`
	AccountID    snowflake.ID `json:"accountId"`
	GuildID      snowflake.ID `json:"guildId,omitempty"`
	ChannelID    snowflake.ID `json:"channelId,omitempty"`
	MessageID    snowflake.ID `json:"messageId,omitempty"`
	ResourceID   snowflake.ID `json:"resourceId,omitempty"`
	Path         string       `json:"path,omitempty"`
}

type notificationCenter interface {
	systemNotes
	Conversations() (map[string]string, error)
	RemoveConversation(thread string) error
}

type desktop struct {
	notes notificationCenter
	dock  *dock.DockService
	call  callAttention
}

type callTarget struct {
	account, channel, message snowflake.ID
}

type callAttention struct {
	mu      sync.Mutex
	session *state.State
	target  callTarget
	focused bool
	closed  bool

	cancel func()
}

func (s *AppService) ServiceStartup(ctx context.Context, opts application.ServiceOptions) error {
	if a := s.c.app.Load(); a != nil {
		if err := s.startTray(a); err != nil {
			return err
		}
	}
	s.c.clearNotificationIcons()
	d := &s.c.desktop
	d.dock = dock.New()
	if err := d.dock.ServiceStartup(ctx, opts); err != nil {
		return err
	}
	notes, err := startNotifications(ctx, opts)
	if err != nil {
		s.c.log.Warn("desktop notifications unavailable", "err", err)
		return nil
	}
	notes.OnNotificationResponse(s.c.onNotification)
	d.notes = notes
	return nil
}

func (s *AppService) ServiceShutdown() error {
	s.paymentSDK.invalidate(true)
	d := &s.c.desktop
	s.c.mu.Lock()
	s.c.alerts.account = 0
	s.c.alerts.noticeID = ""
	s.c.mu.Unlock()
	s.c.updateCallAttention(func(a *callAttention) {
		a.closed = true
		a.session = nil
	})
	var err error
	if d.notes != nil {
		d.notes.OnNotificationResponse(nil)
		err = d.notes.ServiceShutdown()
	}
	return errors.Join(err, d.dock.ServiceShutdown())
}

func (c *Core) onNotification(r notifications.NotificationResult) {
	if r.Error != nil {
		c.log.Warn("notification response", "err", r.Error)
		return
	}
	if strings.HasPrefix(r.Response.ID, releaseNoticePrefix) {
		if st := c.releaseClick(r.Response); st != nil {
			c.ShowMainWindow()
			c.emit(EventOpenSettings, map[string]any{"section": "wailscord-updates", "update": st})
		}
		return
	}
	if r.Response.ActionIdentifier != notifications.DefaultActionIdentifier {
		return
	}
	st := c.sess.State()
	if _, ok := st.Me(); ok && notificationClick(st, r.Response) == nil {
		return
	}
	c.mu.Lock()
	c.clicked = &r.Response
	c.mu.Unlock()
	c.sess.Wake("notification click")
	c.ShowMainWindow()
	c.emit(EventNavigate, nil)
}

func (s *AppService) TakeNotification(account snowflake.ID) map[string]any {
	c := s.c
	st := c.sess.State()
	if me, ok := st.Me(); !ok || me.ID != account {
		return nil
	}
	c.mu.Lock()
	clicked := c.clicked
	c.clicked = nil
	c.mu.Unlock()
	if clicked == nil {
		return nil
	}
	return notificationClick(st, *clicked)
}

func (c *Core) ShowMainWindow() {
	a := c.app.Load()
	if a == nil {
		return
	}
	application.InvokeSync(func() {
		if a.Context().Err() != nil {
			return
		}
		w, ok := a.Window.GetByName(MainWindow)
		if !ok {
			return
		}
		c.hidden.Store(false)
		if runtime.GOOS == "darwin" {
			a.Show()
		}
		if runtime.GOOS != "windows" || w.IsMinimised() {
			w.UnMinimise()
		}
		w.Show().Focus()
	})
}

func notificationClick(st *state.State, response notifications.NotificationResponse) map[string]any {
	if response.ActionIdentifier != notifications.DefaultActionIdentifier {
		return nil
	}
	id := func(key string) snowflake.ID {
		raw, _ := response.UserInfo[key].(string)
		value, err := snowflake.Parse(raw)
		if err != nil {
			return 0
		}
		return value
	}
	kind, _ := response.UserInfo["kind"].(string)
	n := Notification{Kind: kind, AccountID: id("accountId"), ChannelID: id("channelId")}
	if _, present := response.UserInfo["channelId"]; present && n.ChannelID == 0 {
		return nil
	}
	if n.isResource() {
		n.GuildID, n.ResourceID = id("guildId"), id("resourceId")
	} else if n.Kind == "extension" {
		n.ResourceID = id("resourceId")
		n.Path, _ = response.UserInfo["path"].(string)
	} else if n.isFriend() {
		n.ResourceID = id("resourceId")
	} else {
		n.MessageID = id("messageId")
	}
	if !n.allowed(st) {
		return nil
	}
	return n.target()
}

func (n Notification) isResource() bool {
	return n.Kind == "stage" || n.Kind == "stage-invite" || n.Kind == "event"
}

func (n Notification) isFriend() bool {
	return n.Kind == "friend-request" || n.Kind == "friend-accepted" || n.Kind == "friend-playing"
}

func (n Notification) allowed(st *state.State) bool {
	if n.isFriend() {
		return n.ChannelID == 0 && n.GuildID == 0 && n.MessageID == 0 &&
			st.CanNotifyRelationship(n.AccountID, n.ResourceID, n.Kind != "friend-request")
	}
	if n.Kind == "restricted-hours" || n.Kind == "extension" {
		me, ok := st.Me()
		return ok && me.ID == n.AccountID && n.ChannelID == 0 && n.GuildID == 0 && n.MessageID == 0 && (n.ResourceID != 0) == (n.Kind == "extension")
	}
	if !n.isResource() {
		return n.MessageID != 0 && n.ChannelID != 0 && st.CanNotify(n.AccountID, n.ChannelID, n.Kind == "reaction")
	}
	if n.GuildID == 0 || n.ResourceID == 0 {
		return false
	}
	if n.Kind == "event" {
		return st.CanNotifyEvent(n.AccountID, n.GuildID, n.ChannelID, n.ResourceID)
	}
	return n.ChannelID != 0 && st.CanNotifyStage(n.AccountID, n.GuildID, n.ChannelID, n.ResourceID, n.Kind == "stage-invite")
}

func (c *Core) flash(enabled bool) {
	if a := c.app.Load(); a != nil {
		if w, ok := a.Window.GetByName(MainWindow); ok && (!enabled || !w.IsFocused()) {
			w.Flash(enabled)
		}
	}
}

func (s *AppService) SetCallAttention(accountID, channelID, messageID snowflake.ID) {
	s.c.updateCallAttention(func(a *callAttention) {
		if channelID == 0 {
			if a.target.account == accountID {
				a.target = callTarget{}
			}
			return
		}
		if a.focused || a.session == nil || a.session != s.c.sess.State() {
			return
		}
		if message, ok := a.session.IncomingCall(accountID, channelID); ok && message == messageID {
			a.target = callTarget{account: accountID, channel: channelID, message: message}
		}
	})
}

func (c *Core) setCallConnected(connected bool) {
	c.updateCallAttention(func(a *callAttention) {
		a.session = nil
		if connected {
			a.session = c.sess.State()
		}
	})
}

func (a *callAttention) recheck(c *Core) {
	t := a.target
	if t.channel == 0 {
		return
	}
	if a.session != nil && !a.focused && a.session == c.sess.State() {
		if message, ok := a.session.IncomingCall(t.account, t.channel); ok && message == t.message {
			return
		}
	}
	a.target = callTarget{}
}

func (c *Core) updateCallAttention(change func(*callAttention)) {
	a := &c.desktop.call
	a.mu.Lock()
	if a.closed {
		a.mu.Unlock()
		return
	}
	previous := a.target
	if change != nil {
		change(a)
	}
	if a.target == previous {
		a.recheck(c)
	}
	dispatch := a.target != previous || a.closed
	a.mu.Unlock()
	if dispatch && c.app.Load() != nil {
		application.InvokeAsync(func() { c.applyCallAttention(c.requestCallAttention) })
	}
}

func (c *Core) applyCallAttention(request func() func()) {
	a := &c.desktop.call
	a.mu.Lock()
	a.recheck(c)
	wanted := a.target.channel != 0
	a.mu.Unlock()
	if wanted && a.cancel == nil {
		a.cancel = request()
	} else if !wanted && a.cancel != nil {
		a.cancel()
		a.cancel = nil
	}
}

func (s *AppService) Notify(n Notification) error {
	st := s.c.sess.State()
	if !n.allowed(st) {
		return nil
	}
	if n.Flash {
		s.c.flash(true)
	}
	notes := s.c.desktop.notes
	if notes == nil {
		return nil
	}
	if ok, err := notes.CheckNotificationAuthorization(); err != nil || !ok {
		return err
	}
	options := n.options()
	if icon := s.c.notificationIcon(n.Icon); icon != "" {
		options.Attachments = []notifications.NotificationAttachment{{Path: icon, Type: "appLogoOverride"}}
	}
	if st != s.c.sess.State() || !n.allowed(st) {
		return nil
	}
	if err := notes.SendNotification(options); err != nil {
		return err
	}
	if st != s.c.sess.State() || !n.allowed(st) {
		return notes.RemoveDeliveredNotification(options.ID)
	}
	return nil
}

func (s *AppService) AllowNotifications() (bool, error) {
	notes := s.c.desktop.notes
	if notes == nil {
		return false, nil
	}
	if ok, err := notes.CheckNotificationAuthorization(); err != nil || ok {
		return ok, err
	}
	allowed, err := notes.RequestNotificationAuthorization()
	if allowed && s.c.push != nil {
		s.c.push.permissionChanged()
	}
	return allowed, err
}

func conversationThread(account, channel snowflake.ID) string {
	return account.String() + "-" + channel.String()
}

func (s *AppService) NotifiedChannels(account snowflake.ID) (map[string]string, error) {
	notes := s.c.desktop.notes
	if notes == nil {
		return nil, nil
	}
	threads, err := notes.Conversations()
	channels := make(map[string]string, len(threads))
	for thread, message := range threads {
		if channel, ok := strings.CutPrefix(thread, account.String()+"-"); ok && channel != "0" {
			channels[channel] = message
		}
	}
	return channels, err
}

func (s *AppService) ClearNotifications(account, channel snowflake.ID) error {
	notes := s.c.desktop.notes
	if notes == nil {
		return nil
	}
	return notes.RemoveConversation(conversationThread(account, channel))
}

func (n Notification) target() map[string]any {
	target := map[string]any{"accountId": n.AccountID.String(), "kind": n.Kind}
	if n.ChannelID != 0 {
		target["channelId"] = n.ChannelID.String()
	}
	if n.isResource() {
		target["guildId"] = n.GuildID.String()
		target["resourceId"] = n.ResourceID.String()
	} else if n.isFriend() || n.Kind == "extension" {
		target["resourceId"] = n.ResourceID.String()
		if n.Path != "" {
			target["path"] = n.Path
		}
	} else if n.Kind != "restricted-hours" {
		target["messageId"] = n.MessageID.String()
	}
	return target
}

func (n Notification) options() notifications.NotificationOptions {
	thread := n.ChannelID
	if thread == 0 {
		thread = n.GuildID
	}
	account := n.AccountID.String()
	var id string
	if n.Kind == "restricted-hours" {
		id = "wailscord-" + account + "-restricted-hours"
	} else if n.isResource() || n.isFriend() || n.Kind == "extension" {
		id = "wailscord-" + account + "-" + n.Kind + "-" + n.ResourceID.String()
	} else {
		id = "wailscord-" + account + "-" + n.MessageID.String()
	}
	return notifications.NotificationOptions{
		ID:       id,
		Title:    n.Title,
		Subtitle: n.Conversation,
		Body:     n.Body,
		ThreadID: conversationThread(n.AccountID, thread),
		Data:     n.target(),
		Sound:    &notifications.NotificationSound{Silent: n.Silent || runtime.GOOS != "android"},
	}
}

func (s *AppService) SetBadge(count int) error {
	s.setTrayBadge(count)
	return errors.Join(s.setDockBadge(count), setLauncherBadge(count))
}

func (s *AppService) setDockBadge(count int) error {
	d := s.c.desktop.dock
	switch {
	case count == 0:
		return d.RemoveBadge()
	case count < 0:
		return d.SetBadge("•")
	default:
		return d.SetBadge(strconv.Itoa(count))
	}
}
