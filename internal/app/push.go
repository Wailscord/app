package app

import (
	"context"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

const pushTimeout = 30 * time.Second

type pushSession interface {
	SetPushToken(token string)
	RegisterPush(ctx context.Context) error
	SavedAccounts() ([]session.SavedAccount, error)
	MatchesLogin(id string) bool
}

type pushHost interface {
	PushAllowed(ask bool) (bool, error)
	SetPushAccounts(current string, names map[string]string) error
}

type pushRegistration struct {
	sess pushSession
	host pushHost
	log  *slog.Logger

	running sync.Mutex

	mu             sync.Mutex
	token          string
	online, denied bool
	wanted, done   uint64
}

func (p *pushRegistration) connection(state string) {
	p.mu.Lock()
	p.online = state == "ready" || state == "resumed"
	if state == "ready" {
		p.wanted++
	}
	p.mu.Unlock()
	switch state {
	case "ready":
		go func() {
			p.publishAccounts()
			p.register(true)
		}()
	case "resumed":
		go p.register(false)
	case "logged-out":
		go p.publishAccounts()
	}
}

func (p *pushRegistration) setToken(token string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if token == p.token {
		return
	}
	p.token = token
	p.wanted++
	p.sess.SetPushToken(token)
	if p.online {
		go p.register(false)
	}
}

func (p *pushRegistration) accountsChanged() {
	p.mu.Lock()
	p.wanted++
	p.mu.Unlock()
	go func() {
		p.publishAccounts()
		p.register(false)
	}()
}

func (p *pushRegistration) permissionChanged() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.denied {
		go p.register(true)
	}
}

func (p *pushRegistration) publishAccounts() {
	p.running.Lock()
	defer p.running.Unlock()
	accounts, err := p.sess.SavedAccounts()
	if err != nil {
		p.log.Warn("read accounts for push notifications", "err", err)
		return
	}
	current, names := "", make(map[string]string, len(accounts))
	for _, a := range accounts {
		if a.Invalid {
			continue
		}
		names[a.ID] = a.Username
		if p.sess.MatchesLogin(a.ID) {
			current = a.ID
		}
	}
	if err := p.host.SetPushAccounts(current, names); err != nil {
		p.log.Warn("store accounts for push notifications", "err", err)
	}
}

func (p *pushRegistration) register(ask bool) {
	p.running.Lock()
	defer p.running.Unlock()
	if !p.isOnline() {
		return
	}
	allowed, err := p.host.PushAllowed(ask)
	if err != nil {
		p.log.Warn("read notification permission", "err", err)
		return
	}
	p.mu.Lock()
	p.denied = !allowed
	wanted, due := p.wanted, allowed && p.online && p.token != "" && p.done != p.wanted
	p.mu.Unlock()
	if !due {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), pushTimeout)
	defer cancel()
	if err := p.sess.RegisterPush(ctx); err != nil {
		p.log.Warn("register push notifications", "err", err)
		return
	}
	p.mu.Lock()
	p.done = wanted
	p.mu.Unlock()
}

func (p *pushRegistration) isOnline() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.online
}

func pushPath(links ...string) string {
	for _, link := range links {
		if !strings.HasPrefix(link, "/") {
			site := discordPage.FindString(link)
			if site == "" {
				scheme, rest, _ := strings.Cut(link, "://")
				if scheme != "discord" && scheme != "com.discord" {
					continue
				}
				link = "/" + strings.TrimPrefix(rest, "-/")
			} else {
				link = "/" + link[len(site):]
			}
		}
		if path, _, ok := desktopLinkPath("wailscord://-" + link); ok {
			return path
		}
	}
	return ""
}

func (c *Core) openPush(ctx context.Context, data map[string]string) error {
	account, err := snowflake.Parse(data["accountId"])
	if err != nil {
		return err
	}
	if err := c.useAccount(ctx, account.String()); err != nil {
		return err
	}
	path := pushPath(data["link"], data["fallback"])
	if path == "" {
		return nil
	}
	c.mu.Lock()
	c.link = desktopLink{path: path, account: account}
	c.mu.Unlock()
	c.emit(EventDesktopLink, nil)
	return nil
}

func (c *Core) useAccount(ctx context.Context, target string) error {
	c.bootMu.Lock()
	if !c.sess.LoggedIn() {
		defer c.bootMu.Unlock()
		return c.sess.SelectLogin(target)
	}
	c.bootMu.Unlock()
	if c.sess.MatchesLogin(target) {
		return nil
	}
	attempt, err := c.accountAttempt(c.sess.AccountID())
	if err != nil {
		return err
	}
	return c.selectAccount(ctx, attempt, target, "")
}
