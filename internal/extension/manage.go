package extension

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/Wailscord/app/sdk"
)

var (
	errOwnExtension  = errors.New("an extension can't change itself")
	errStillStarting = errors.New("other extensions can only be changed after the start")
)

func (r *Registry) installed(except string) []sdk.InstalledExtension {
	out := []sdk.InstalledExtension{}
	for _, info := range r.List() {
		m := info.Manifest
		if m.ID == except {
			continue
		}
		out = append(out, sdk.InstalledExtension{ID: m.ID, Name: m.Name, Version: m.Version, Description: m.Description,
			Enabled: info.Enabled, Status: string(info.Status), Settings: m.Settings, Values: info.Settings})
	}
	return out
}

func (h *Host) checkOther(id string) error {
	if id == h.m.ID {
		return errOwnExtension
	}
	if h.reg.status(h.m.ID) != StatusRunning {
		return errStillStarting
	}
	if _, ok := h.reg.Get(id); !ok {
		return fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	}
	return nil
}

func (h *Host) enableOther(id string, enabled bool) error {
	if err := h.checkOther(id); err != nil {
		return err
	}
	ctx := context.WithoutCancel(h.ctx)
	if enabled {
		return h.reg.Enable(ctx, id, false)
	}
	if slices.Contains(h.reg.runningDependents(id), h.m.ID) {
		return fmt.Errorf("%s needs %s, so only the user can turn it off", h.m.ID, id)
	}
	_, err := h.reg.Disable(ctx, id)
	return err
}

func (h *Host) changeOther(in sdk.ChangeParams) error {
	if err := h.checkOther(in.Extension); err != nil {
		return err
	}
	var value any
	if err := json.Unmarshal(in.Value, &value); err != nil {
		return err
	}
	return h.reg.SetSetting(in.Extension, in.Key, value)
}
