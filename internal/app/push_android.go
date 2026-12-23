package app

import (
	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
)

type androidPush struct{}

func (androidPush) PushAllowed(ask bool) (bool, error) {
	if ask {
		return androidhost.AskNotificationsOnce()
	}
	return androidhost.NotificationsAllowed(false)
}

func (androidPush) SetPushAccounts(current string, names map[string]string) error {
	return androidhost.SetPushAccounts(current, names)
}

func (c *Core) startPush() {
	c.push = &pushRegistration{sess: c.sess, host: androidPush{}, log: c.log}
	c.opts.Bus.Subscribe(session.TopicConnection, func(e bus.Event) {
		if event, ok := e.Payload.(session.ConnectionEvent); ok {
			c.push.connection(event.State)
		}
	})
}

func (s *AppService) SetPushSettings(settings androidhost.PushSettings) error {
	return androidhost.SetPushSettings(settings)
}
