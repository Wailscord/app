package app

import (
	"crypto/rand"
	jsonv2 "encoding/json/v2"
	"net/url"
	"slices"

	"github.com/Wailscord/app/sdk/snowflake"
)

var commandShareApps = []snowflake.ID{1247266306231898122, 1257458870390099989, 1276239071764680926}

type MainActivityCommandShare struct {
	Name          string                  `json:"name"`
	Options       []MainActivityOption    `json:"options,omitempty"`
	Content       string                  `json:"content,omitempty"`
	Image         *MainActivityShareImage `json:"image,omitempty"`
	Buttons       []string                `json:"buttons,omitempty"`
	LaunchChannel bool                    `json:"launchChannel,omitempty"`
}

type MainActivityOption struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type MainActivityShareImage struct {
	URL    string `json:"url"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

func commandShare(cmd mainActivityCommand) (*MainActivityCommandShare, bool) {
	var args struct {
		Command       string                  `json:"command"`
		Options       []MainActivityOption    `json:"options"`
		Content       string                  `json:"content"`
		LaunchChannel bool                    `json:"require_launch_channel"`
		Image         *MainActivityShareImage `json:"preview_image"`
		PID           int                     `json:"pid"`
		Components    []struct {
			Type       int `json:"type"`
			Components []struct {
				Type  int    `json:"type"`
				Style int    `json:"style"`
				Label string `json:"label"`
				ID    string `json:"custom_id"`
			} `json:"components"`
		} `json:"components"`
	}
	if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args, jsonv2.RejectUnknownMembers(true)) != nil ||
		!validDialogText(args.Command, 32, false) || len(args.Options) > 25 || len(args.Components) > 5 ||
		args.Content != "" && !validDialogText(args.Content, 2000, true) {
		return nil, false
	}
	share := &MainActivityCommandShare{Name: args.Command, Options: args.Options, Content: args.Content, LaunchChannel: args.LaunchChannel, Image: args.Image}
	for _, option := range args.Options {
		if !validDialogText(option.Name, 32, false) || len(option.Value) > 6000 {
			return nil, false
		}
	}
	if share.Image != nil {
		source, err := url.Parse(share.Image.URL)
		if err != nil || source.Scheme != "https" || source.Host == "" || source.User != nil || share.Image.Width < 1 || share.Image.Height < 1 {
			return nil, false
		}
	}
	for _, row := range args.Components {
		if row.Type != 1 || len(row.Components) > 5 {
			return nil, false
		}
		for _, button := range row.Components {
			if button.Type != 2 || button.Style < 1 || button.Style > 5 || button.Label != "" && !validDialogText(button.Label, 80, false) {
				return nil, false
			}
			if button.Label != "" {
				share.Buttons = append(share.Buttons, button.Label)
			}
		}
	}
	return share, true
}

func (r *mainActivityRPC) requestCommandShare(cmd mainActivityCommand) []activityPacket {
	h := r.host
	if !slices.Contains(commandShareApps, h.app.ID) {
		return []activityPacket{cmd.reply(mainActivityError{4002, "Unsupported application."})}
	}
	if !r.authorized() {
		return []activityPacket{cmd.reply(mainActivityError{4009, "Activity authorization required."})}
	}
	share, ok := commandShare(cmd)
	if !ok {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid command share request."})}
	}
	if share.LaunchChannel && h.location.channelID == 0 {
		return []activityPacket{cmd.reply(mainActivityError{4002, "No channel found"})}
	}
	ctx, cancel := r.reviewContext()
	event := MainActivityEvent{Type: "shareCommand", RequestID: rand.Text(), Command: share}
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return []activityPacket{cmd.reply(mainActivityError{4002, "The activity is not visible."})}
	}
	go func() {
		defer h.finishDecision()
		shared := h.present(ctx, pending, event)
		cancel()
		if !h.post(cmd.reply(map[string]bool{"success": shared})) {
			h.lease.revoke()
		}
	}()
	return nil
}
