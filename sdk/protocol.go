package sdk

import (
	"encoding/json"
	"net/url"

	"github.com/Wailscord/app/sdk/snowflake"
)

// InitializeParams are the parameters of the "initialize" request, which a backend answers once it is ready.
type InitializeParams struct {
	API int `json:"api"`
	// AppVersion is the version of Wailscord.
	AppVersion string   `json:"appVersion"`
	Platform   Platform `json:"platform"`
	Arch       string   `json:"arch"`
	Manifest   Manifest `json:"manifest"`
	// Settings are the current values, with defaults for those the user never changed.
	Settings map[string]any `json:"settings"`
	// DataDir is a folder only this extension uses. In a WebAssembly backend it is "/data".
	DataDir string `json:"dataDir"`
}

// RequestParams are the parameters of "discord.request".
type RequestParams struct {
	Method string          `json:"method,omitempty"`
	Path   string          `json:"path"`
	Query  url.Values      `json:"query,omitempty"`
	Body   json.RawMessage `json:"body,omitempty"`
	Reason string          `json:"reason,omitempty"`
	Login  *Login          `json:"login,omitempty"`
}

// SettingsParams are the parameters of "discord.updateUserSettings".
type SettingsParams struct {
	Patch json.RawMessage `json:"patch"`
	// Guard is a number the host sends back in a "guard" request right before it saves. Zero means no guard.
	Guard int64  `json:"guard,omitempty"`
	Login *Login `json:"login,omitempty"`
}

// UploadParams are the parameters of "discord.upload". Data is base64 in JSON.
type UploadParams struct {
	ChannelID snowflake.ID `json:"channelId"`
	Name      string       `json:"name"`
	Data      []byte       `json:"data"`
	Login     *Login       `json:"login,omitempty"`
}

// StickerParams are the parameters of "discord.createSticker".
type StickerParams struct {
	GuildID snowflake.ID `json:"guildId"`
	Sticker Sticker      `json:"sticker"`
	Reason  string       `json:"reason,omitempty"`
	Login   *Login       `json:"login,omitempty"`
}

// GatewayParams are the parameters of "discord.gatewaySend".
type GatewayParams struct {
	Op    int             `json:"op"`
	Data  json.RawMessage `json:"d"`
	Login *Login          `json:"login,omitempty"`
}

// StateParams are the parameters of the "state" requests. Each uses only the fields it needs.
type StateParams struct {
	Kind  Entity         `json:"kind,omitempty"`
	ID    snowflake.ID   `json:"id,omitzero"`
	IDs   []snowflake.ID `json:"ids,omitempty"`
	Limit int            `json:"limit,omitempty"`
}

// ExpressionResult is the answer of "state.guildExpression".
type ExpressionResult struct {
	Object  json.RawMessage `json:"object,omitempty"`
	GuildID snowflake.ID    `json:"guildId"`
}

// MethodParams are the parameters of "call", which carries a call from the frontend to the backend.
type MethodParams struct {
	Method string          `json:"method"`
	Args   json.RawMessage `json:"args,omitempty"`
}

// EmitParams are the parameters of "emit", which sends an event from the backend to the frontend.
type EmitParams struct {
	Event   string          `json:"event"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

// ServiceParams are the parameters of "service.call" and "serviceCall".
type ServiceParams struct {
	Service string          `json:"service"`
	Method  string          `json:"method,omitempty"`
	Args    json.RawMessage `json:"args,omitempty"`
	Login   *Login          `json:"login,omitempty"`
}

// ServiceChange is the parameter of the "serviceChanged" notification.
type ServiceChange struct {
	Service   string `json:"service"`
	Available bool   `json:"available"`
}

// SettingChange is the parameter of the "settingChanged" notification.
type SettingChange struct {
	Key   string `json:"key"`
	Value any    `json:"value"`
}

// SubscribeParams are the parameters of "subscribe" and "unsubscribe".
type SubscribeParams struct {
	// ID is chosen by the extension and comes back with each event.
	ID    int64  `json:"id"`
	Topic string `json:"topic,omitempty"`
}

// EventParams are the parameters of the "event" notification.
type EventParams struct {
	ID int64 `json:"id"`
	Event
}

// LogParams are the parameters of "log".
type LogParams struct {
	// Level is "debug", "info", "warn" or "error".
	Level   string         `json:"level"`
	Message string         `json:"message"`
	Attrs   map[string]any `json:"attrs,omitempty"`
}

// StorageParams are the parameters of the "storage" requests.
type StorageParams struct {
	Key   string          `json:"key"`
	Value json.RawMessage `json:"value,omitempty"`
}

// ToolCallParams are the parameters of "tools.call".
type ToolCallParams struct {
	Extension string   `json:"extension"`
	Call      ToolCall `json:"call"`
}

// GuardParams are the parameters of the "guard" request.
type GuardParams struct {
	ID int64 `json:"id"`
}

// GuardResult is the answer of the "guard" request.
type GuardResult struct {
	Version *int `json:"version"`
}

// EnableParams are the parameters of "extensions.enable".
type EnableParams struct {
	Extension string `json:"extension"`
	Enabled   bool   `json:"enabled"`
}

// ChangeParams are the parameters of "extensions.change".
type ChangeParams struct {
	Extension string          `json:"extension"`
	Key       string          `json:"key"`
	Value     json.RawMessage `json:"value"`
}

// InstalledExtension is an entry of the answer to "extensions.list".
type InstalledExtension struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Enabled     bool   `json:"enabled"`
	// Status is "running", "stopped", "failed" or another state of the extension.
	Status string `json:"status"`
	// Settings are the declared settings.
	Settings []Setting `json:"settings"`
	// Values are the current settings. A secret is only true or false, depending on whether it is set.
	Values map[string]any `json:"values"`
}

// ActivityParams are the parameters of "presence.setActivity".
type ActivityParams struct {
	Activity json.RawMessage `json:"activity"`
}

// FetchRequest is an HTTP request to a site other than Discord.
type FetchRequest struct {
	// Method defaults to GET.
	Method  string              `json:"method,omitempty"`
	URL     string              `json:"url"`
	Headers map[string][]string `json:"headers,omitempty"`
	Body    []byte              `json:"body,omitempty"`
	// File stores the answer in [Host.DataDir] under this name and leaves the Body of the response empty. A large file
	// arrives faster this way and can have up to 256 MB, while an answer without File can have 32 MB. An existing file is
	// replaced only by a complete answer with a 2xx status.
	File string `json:"file,omitempty"`
}

// FetchResponse is the answer to a [FetchRequest]. Statuses such as 404 are not errors.
type FetchResponse struct {
	Status  int                 `json:"status"`
	Headers map[string][]string `json:"headers"`
	Body    []byte              `json:"body"`
}
