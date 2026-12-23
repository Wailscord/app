package app

import (
	"errors"
	"sync/atomic"

	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/session"
)

const gateNoticeID = "wailscord-gate"

var background atomic.Bool

func (c *Core) applyHostPreferences(previous, next Preferences) error {
	if previous.Background != next.Background {
		if err := setBackground(next.Background); err != nil {
			return err
		}
	}
	if previous.LoginLinks != next.LoginLinks {
		return androidhost.ClaimLinks(next.LoginLinks)
	}
	return nil
}

func setBackground(on bool) error {
	if on {
		allowed, err := androidhost.NotificationsAllowed(true)
		if err != nil {
			return err
		}
		if !allowed {
			// myoo-ignore: go-error-string-format
			return errors.New("Allow notifications for Wailscord in Android's settings first.")
		}
	}
	background.Store(on)
	return androidhost.SetBackground(on)
}

func (c *Core) readHostPreferences(*Preferences) {}

func (c *Core) restoreHostPreferences(p Preferences) error {
	background.Store(p.Background)
	if !p.Background {
		return nil
	}
	return androidhost.SetBackground(true)
}

func (c *Core) hostConnection(event session.ConnectionEvent) {
	if !background.Load() {
		return
	}
	var err error
	switch event.State {
	case "ready", "resumed":
		err = errors.Join(androidhost.SetBackground(true), androidhost.SetConnected(true), androidhost.CancelNotification(gateNoticeID))
	case "logged-out":
		if !event.Switching {
			err = androidhost.SetBackground(false)
		}
	default:
		err = androidhost.SetConnected(false)
	}
	if err != nil {
		c.log.Warn("background connection", "err", err)
	}
}

func (c *Core) hostSignedOut() {
	if err := androidhost.SetBackground(false); err != nil {
		c.log.Warn("stop background connection", "err", err)
	}
}

func (c *Core) hostGate() {
	if !background.Load() || c.sess.Focused() {
		return
	}
	err := androidhost.Notify(androidhost.Notification{
		ID: gateNoticeID, Title: "Wailscord is not connected",
		Body: "Discord released an update. Open Wailscord to confirm it. Until then you get no notifications.",
	})
	if err != nil {
		c.log.Warn("background notice", "err", err)
	}
}
