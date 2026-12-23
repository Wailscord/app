package app

import (
	"context"
	"crypto/rand"
	"encoding/json/v2"
	"errors"
	"net/url"
	"time"
)

type MainActivityMenu struct {
	Type      string                 `json:"type"`
	X         *float64               `json:"x"`
	Y         *float64               `json:"y"`
	Items     []MainActivityMenuItem `json:"items,omitempty"`
	ID        string                 `json:"id,omitempty"`
	ChannelID string                 `json:"channel_id,omitempty"`
	URL       string                 `json:"url,omitempty"`

	selectable map[string]bool
	image      *url.URL
}

type MainActivityMenuItem struct {
	Type     string                 `json:"type"`
	ID       string                 `json:"id,omitempty"`
	Label    string                 `json:"label,omitempty"`
	Subtext  string                 `json:"subtext,omitempty"`
	Icon     string                 `json:"icon,omitempty"`
	Color    string                 `json:"color,omitempty"`
	Disabled bool                   `json:"disabled,omitempty"`
	Checked  bool                   `json:"checked,omitempty"`
	Group    string                 `json:"group,omitempty"`
	Items    []MainActivityMenuItem `json:"items,omitempty"`
}

type activityMenuChoice struct {
	selectable map[string]bool
	selected   string
}

func validActivityMenuIcon(name string) bool {
	switch name {
	case "", "add", "remove", "check", "close", "copy", "link", "edit", "delete", "share", "download", "upload",
		"send", "refresh", "retry", "exit", "search", "filter", "settings", "wrench", "home", "compass", "globe",
		"more", "info", "question", "warning", "bug", "shield", "lock", "eye", "eye_slash", "bell", "bell_slash",
		"clock", "calendar", "image", "video", "file", "folder", "book", "clipboard", "list", "inbox", "tag",
		"bookmark", "flag", "star", "heart", "microphone", "play", "pause", "user", "chat", "crown", "trophy",
		"medal", "game_controller", "dice", "puzzle", "sparkles", "gift", "fire", "lightbulb", "robot",
		"paint_palette":
		return true
	}
	return false
}

func (m *MainActivityMenu) validate(items []MainActivityMenuItem, submenu, disabled bool) bool {
	if len(items) == 0 || len(items) > 30 {
		return false
	}
	rows := false
	for i := range items {
		item := &items[i]
		switch item.Type {
		case "separator":
			if item.ID != "" || item.Label != "" || item.Subtext != "" || item.Icon != "" || item.Color != "" ||
				item.Disabled || item.Checked || item.Group != "" || item.Items != nil {
				return false
			}
			continue
		case "", "item":
			item.Type = "item"
		case "checkbox", "radio":
			if item.Items != nil {
				return false
			}
		default:
			return false
		}
		switch item.Color {
		case "", "default", "danger", "brand", "premium", "success":
		default:
			return false
		}
		if !validDialogText(item.ID, 64, false) || !validDialogText(item.Label, 100, false) ||
			item.Subtext != "" && !validDialogText(item.Subtext, 100, false) ||
			item.Group != "" && !validDialogText(item.Group, 64, false) || !validActivityMenuIcon(item.Icon) {
			return false
		}
		if _, duplicate := m.selectable[item.ID]; duplicate {
			return false
		}
		rows = true
		m.selectable[item.ID] = !disabled && !item.Disabled && len(item.Items) == 0
		if submenu && item.Items != nil || len(item.Items) != 0 && !m.validate(item.Items, true, item.Disabled) {
			return false
		}
	}
	return rows
}

func (cmd mainActivityCommand) parseMenu() *MainActivityMenu {
	var m MainActivityMenu
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &m, json.RejectUnknownMembers(true)) != nil ||
		m.X == nil || m.Y == nil || !validActivityPoint(*m.X, *m.Y) {
		return nil
	}
	if m.Type == "custom" {
		m.selectable = make(map[string]bool)
		if m.ID != "" || m.ChannelID != "" || m.URL != "" || !m.validate(m.Items, false, false) {
			return nil
		}
		return &m
	}
	if m.Items != nil {
		return nil
	}
	switch m.Type {
	case "user", "channel":
		if !validActivityTargetID(m.ID) || m.ChannelID != "" || m.URL != "" {
			return nil
		}
	case "message":
		if !validActivityTargetID(m.ID) || !validActivityTargetID(m.ChannelID) || m.URL != "" {
			return nil
		}
	case "image":
		m.image = activityMediaURL(m.URL)
		if m.image == nil || m.ID != "" || m.ChannelID != "" {
			return nil
		}
	default:
		return nil
	}
	return &m
}

func (h *mainActivityHost) showMenu(cmd mainActivityCommand) []activityPacket {
	if !h.location.assignedFrame() {
		return []activityPacket{cmd.reply(mainActivityError{4006, "This frame cannot open a menu."})}
	}
	menu := cmd.parseMenu()
	if menu == nil {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid menu request."})}
	}
	if menu.Type != "custom" {
		return h.presentViewer(cmd, MainActivityEvent{Type: "resourceMenu", Menu: menu})
	}
	event := MainActivityEvent{Type: "menu", RequestID: rand.Text(), Menu: menu}
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return []activityPacket{cmd.reply(map[string]bool{"opened": false})}
	}
	cmd.Args = nil
	go func() {
		defer cancel()
		defer h.finishDecision()
		opened := h.present(ctx, pending, event)
		data := map[string]any{"opened": opened}
		if opened {
			data["selected_id"] = nil
			if id := pending.menu.selected; id != "" {
				data["selected_id"] = id
			}
		}
		if !h.post(cmd.reply(data)) {
			h.lease.revoke()
		}
	}()
	return nil
}

func (d *mainActivityDecision) chooseMenu(id, selection string) error {
	if d == nil || d.menu == nil || d.id != id || d.answered || selection != "" && !d.menu.selectable[selection] {
		return errors.New("activity menu choice unavailable")
	}
	d.answered = true
	d.menu.selected = selection
	d.answer <- true
	return nil
}

func (s *AppService) CompleteMainActivityMenu(ctx context.Context, id, requestID, selection, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	return h.pending.chooseMenu(requestID, selection)
}
