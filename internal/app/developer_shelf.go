package app

import (
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type developerActivity struct {
	ID          snowflake.ID `json:"id"`
	Name        string       `json:"name"`
	Icon        string       `json:"icon,omitempty"`
	Description string       `json:"description,omitempty"`
	Surfaces    []int        `json:"embedded_surfaces"`
	Config      *struct {
		ApplicationID snowflake.ID        `json:"application_id,omitzero"`
		AgeGate       bool                `json:"requires_age_gate,omitempty"`
		Platforms     []string            `json:"supported_platforms"`
		Preview       snowflake.ID        `json:"activity_preview_video_asset_id,omitzero"`
		Client        *developerWebLabels `json:"client_platform_config,omitempty"`
	} `json:"embedded_activity_config,omitempty"`
	Classification *state.ActivityClassification `json:"content_classification,omitempty"`
}

type developerWebLabels struct {
	Web struct {
		Type  int    `json:"label_type"`
		From  string `json:"label_from"`
		Until string `json:"label_until"`
	} `json:"web"`
}

func (labels *developerWebLabels) valid() bool {
	if labels.Web.Type != 1 && labels.Web.Type != 2 {
		return false
	}
	from, err := time.Parse(time.RFC3339Nano, labels.Web.From)
	if err != nil {
		return false
	}
	until, err := time.Parse(time.RFC3339Nano, labels.Web.Until)
	return err == nil && from.Before(until)
}

type developerAsset struct {
	ID   snowflake.ID `json:"id"`
	Name string       `json:"name"`
}

func developerActivityShelf(raw json.RawMessage) (json.RawMessage, error) {
	var input struct {
		Applications []developerActivity         `json:"applications"`
		Assets       map[string][]developerAsset `json:"assets"`
	}
	if err := json.Unmarshal(raw, &input); err != nil || input.Applications == nil {
		return nil, errors.New("invalid developer activity shelf")
	}
	type card struct {
		developerActivity
		Cover snowflake.ID `json:"cover_id,omitzero"`
	}
	cards := make([]card, 0, len(input.Applications))
	seen := make(map[snowflake.ID]bool)
	for i := range input.Applications {
		app := &input.Applications[i]
		if !slices.Contains(app.Surfaces, 0) {
			continue
		}
		if app.ID == 0 || app.Name == "" || seen[app.ID] || app.Config != nil && app.Config.ApplicationID != 0 && app.Config.ApplicationID != app.ID {
			return nil, errors.New("invalid developer activity identity")
		}
		seen[app.ID] = true
		if config := app.Config; config != nil && config.Client != nil && !config.Client.valid() {
			config.Client = nil
		}
		var cover snowflake.ID
		for _, asset := range input.Assets[app.ID.String()] {
			if asset.Name == "embedded_cover" && asset.ID != 0 {
				cover = asset.ID
				break
			}
		}
		cards = append(cards, card{developerActivity: *app, Cover: cover})
	}
	return json.Marshal(cards)
}
