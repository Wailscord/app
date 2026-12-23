package app

import "encoding/json/v2"

type MainActivityMedia struct {
	Items         []MainActivityMediaItem `json:"items"`
	StartingIndex int                     `json:"starting_index"`
}

type MainActivityMediaItem struct {
	URL    string   `json:"url"`
	Type   string   `json:"type"`
	Width  *float64 `json:"width,omitempty"`
	Height *float64 `json:"height,omitempty"`
	Alt    string   `json:"alt,omitempty"`
}

func (cmd mainActivityCommand) mediaEvent() MainActivityEvent {
	var media MainActivityMedia
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &media, json.RejectUnknownMembers(true)) != nil ||
		len(media.Items) == 0 || len(media.Items) > 50 || media.StartingIndex < 0 || media.StartingIndex >= len(media.Items) {
		return MainActivityEvent{}
	}
	for i := range media.Items {
		item := &media.Items[i]
		switch item.Type {
		case "", "image":
			item.Type = "image"
		case "video":
			if item.Width == nil || item.Height == nil {
				return MainActivityEvent{}
			}
		default:
			return MainActivityEvent{}
		}
		if item.Width != nil && (*item.Width < 1 || *item.Width > 16384) ||
			item.Height != nil && (*item.Height < 1 || *item.Height > 16384) ||
			item.Alt != "" && !validDialogText(item.Alt, 1024, true) || activityMediaURL(item.URL) == nil {
			return MainActivityEvent{}
		}
	}
	return MainActivityEvent{Type: "media", Media: &media}
}
