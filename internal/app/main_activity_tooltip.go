package app

import "encoding/json"

type activityTooltip struct {
	Text     string  `json:"text"`
	Shortcut string  `json:"shortcut,omitempty"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Position string  `json:"position,omitempty"`
	Align    string  `json:"align,omitempty"`
}

func parseActivityTooltip(raw json.RawMessage) *activityTooltip {
	var args map[string]any
	if json.Unmarshal(raw, &args) != nil {
		return nil
	}
	x, xOK := args["x"].(float64)
	y, yOK := args["y"].(float64)
	text, _ := args["text"].(string)
	if !xOK || !yOK || !validActivityPoint(x, y) || !validDialogText(text, 200, true) {
		return nil
	}
	tip := &activityTooltip{Text: text, X: x, Y: y}
	for key, value := range args {
		s, _ := value.(string)
		switch key {
		case "x", "y", "text":
		case "shortcut":
			if !validDialogText(s, 32, false) {
				return nil
			}
			tip.Shortcut = s
		case "align", "position":
			if s != "top" && s != "bottom" && s != "left" && s != "right" && !(key == "align" && s == "center") {
				return nil
			}
			if key == "align" {
				tip.Align = s
			} else {
				tip.Position = s
			}
		default:
			return nil
		}
	}
	return tip
}

func (h *mainActivityHost) updateTooltip(cmd mainActivityCommand) any {
	if !h.location.assignedFrame() {
		return mainActivityError{4006, "This frame cannot display tooltips."}
	}
	show := cmd.Command == "SHOW_TOOLTIP"
	var tip *activityTooltip
	if show {
		tip = parseActivityTooltip(cmd.Args)
	}
	if cmd.Event != "" || show && tip == nil || !show && !cmd.noArgs() {
		return mainActivityError{4000, "Invalid tooltip request."}
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	visible := h.bounds.Visible && h.pending == nil && h.lease.valid()
	if visible {
		if err := h.view.tooltip(h.ctx, tip); err != nil {
			return mainActivityError{1000, "Activity tooltip unavailable."}
		}
	}
	if !show {
		return map[string]bool{"hidden": true}
	}
	return map[string]bool{"shown": visible}
}
