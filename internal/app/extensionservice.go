package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/catalog"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/internal/session"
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

func (s *ExtensionService) FinishTool(id string, result json.RawMessage, problem string) {
	s.c.reg.FinishTool(id, result, problem)
}

func (s *ExtensionService) SaveFile(ctx context.Context, name string, data []byte) (bool, error) {
	a := s.c.app.Load()
	if a == nil {
		return false, errNoApp
	}
	dst, err := saveDialog(a, attachmentFilename(name), "Save file")
	if err != nil || dst == "" {
		return false, err
	}
	if err := writeDownload(ctx, dst, int64(len(data)), io.NopCloser(bytes.NewReader(data)), ctx.Err); err != nil {
		return false, err
	}
	return true, nil
}

func (s *ExtensionService) SetClientOptions(o session.ClientOptions) error {
	return s.c.sess.SetClientOptions(o)
}

func (s *ExtensionService) EndIdle() { s.c.sess.EndIdle() }

func (s *ExtensionService) Catalog(ctx context.Context, refresh bool) catalog.Result {
	return s.c.opts.Catalog.List(ctx, refresh)
}

func (s *ExtensionService) Featured() []string { return catalog.Featured }

func (s *ExtensionService) Flags() []catalog.Flag { return s.c.opts.Catalog.Flags() }

func (s *ExtensionService) Updates(ctx context.Context) ([]catalog.Entry, error) {
	if !s.c.checksForUpdates() {
		return []catalog.Entry{}, nil
	}
	var repos []string
	for _, info := range s.c.reg.List() {
		if info.Repo != "" && !slices.Contains(repos, info.Repo) {
			repos = append(repos, info.Repo)
		}
	}
	return s.c.opts.Catalog.Offers(ctx, repos)
}

func (s *ExtensionService) Install(ctx context.Context, repo, id string, accepted []sdk.Permission) error {
	if installed, ok := s.c.reg.Get(id); ok && !strings.EqualFold(installed.Repo, repo) {
		return fmt.Errorf("%s is already installed from another source. Remove it first", installed.Manifest.Name)
	}
	path, err := s.c.opts.Catalog.Download(ctx, repo, id)
	if err != nil {
		return err
	}
	defer func() {
		if err := os.Remove(path); err != nil {
			s.c.log.Warn("remove extension download", "err", err)
		}
	}()
	return s.c.reg.Install(ctx, path, id, repo, accepted)
}

func (s *ExtensionService) Uninstall(ctx context.Context, id string) error {
	return s.c.reg.Uninstall(ctx, id)
}

func (s *ExtensionService) Reload(ctx context.Context) error { return s.c.reg.Reload(ctx) }
