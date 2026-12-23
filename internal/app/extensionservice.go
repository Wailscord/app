package app

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/Wailscord/app/internal/catalog"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/sdk"
)

type ExtensionService struct{ c *Core }

func (s *ExtensionService) List() []extension.Info { return s.c.reg.List() }

func (s *ExtensionService) OpenFolder() error {
	a := s.c.app.Load()
	if a == nil {
		return errNoApp
	}
	path, err := filepath.Abs(s.c.opts.ExtensionsDir)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	return a.Browser.OpenFile(path)
}

func (s *ExtensionService) Enable(ctx context.Context, id string, withDependencies bool) error {
	return s.c.reg.Enable(ctx, id, withDependencies)
}

func (s *ExtensionService) Disable(ctx context.Context, id string) ([]string, error) {
	stopped, err := s.c.reg.Disable(ctx, id)
	if stopped == nil {
		stopped = []string{}
	}
	return stopped, err
}

func (s *ExtensionService) SetSetting(id, key string, value any) error {
	return s.c.reg.SetSetting(id, key, value)
}

func (s *ExtensionService) Call(ctx context.Context, id, method string, args json.RawMessage) (any, error) {
	return s.c.reg.Call(ctx, id, method, args)
}

func (s *ExtensionService) Host(ctx context.Context, id, method string, params json.RawMessage) (any, error) {
	return s.c.reg.CallHost(ctx, id, method, params)
}

func (s *ExtensionService) Catalog(ctx context.Context, refresh bool) catalog.Result {
	return s.c.opts.Catalog.List(ctx, refresh)
}

func (s *ExtensionService) Featured() []string { return catalog.Featured }

func (s *ExtensionService) Install(ctx context.Context, repo string, accepted []sdk.Permission) error {
	m, path, err := s.c.opts.Catalog.Download(ctx, repo)
	if err != nil {
		return err
	}
	defer func() {
		if err := os.Remove(path); err != nil {
			s.c.log.Warn("remove extension download", "err", err)
		}
	}()
	if installed, ok := s.c.reg.Get(m.ID); ok && !strings.EqualFold(installed.Repo, repo) {
		return fmt.Errorf("%s is already installed from another source. Remove it first", installed.Manifest.Name)
	}
	return s.c.reg.Install(ctx, path, m.ID, repo, accepted)
}

func (s *ExtensionService) Uninstall(ctx context.Context, id string) error {
	return s.c.reg.Uninstall(ctx, id)
}

func (s *ExtensionService) Reload(ctx context.Context) error { return s.c.reg.Reload(ctx) }
