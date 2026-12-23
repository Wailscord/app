package sdk

import (
	"encoding/json"
	"strings"
)

// Topics an extension can subscribe to. A topic that ends in ".*" matches every topic below it, for example
// "discord.dispatch.*".
const (
	// TopicDispatch is followed by the name of a gateway event, such as "MESSAGE_CREATE". The payload is a [Dispatch].
	TopicDispatch = "discord.dispatch."
	// TopicConnection reports with a [Connection] how the connection to Discord changes.
	TopicConnection = "discord.connection"
	// TopicRequest reports each finished REST request with a [RequestTrace].
	TopicRequest = "discord.request"
	// TopicCredentialChanged means Discord replaced the login's token.
	TopicCredentialChanged = "discord.credential_changed"
	// TopicDelegationChanged means Family Center blocked or allowed the account for a while.
	TopicDelegationChanged = "discord.delegation_changed"
)

// MatchTopic reports whether a subscription to pattern receives topic.
func MatchTopic(pattern, topic string) bool {
	prefix, ok := strings.CutSuffix(pattern, "*")
	return pattern == topic || ok && strings.HasSuffix(prefix, ".") && strings.HasPrefix(topic, prefix)
}

// Event is something that happened in Wailscord.
type Event struct {
	Topic   string          `json:"topic"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

// Dispatch is a gateway event.
type Dispatch struct {
	Type string          `json:"t"`
	Seq  int64           `json:"s"`
	Data json.RawMessage `json:"d"`
}

// Dispatch returns the gateway event if e is one.
func (e Event) Dispatch() (Dispatch, bool) {
	var d Dispatch
	ok := strings.HasPrefix(e.Topic, TopicDispatch) && json.Unmarshal(e.Payload, &d) == nil
	return d, ok
}

// Connection is a change of the gateway connection.
type Connection struct {
	// State is "connecting", "identifying", "ready", "resuming", "resumed", "disconnected" or "logged-out".
	State string `json:"state"`
	Error string `json:"error,omitempty"`
	// Fatal means the user must sign in again.
	Fatal bool `json:"fatal,omitempty"`
	// Switching means the user is changing accounts.
	Switching bool `json:"switching,omitempty"`
}

// RequestTrace describes a finished REST request without its content.
type RequestTrace struct {
	Method string `json:"method"`
	// Route is the path with IDs replaced by "xxx".
	Route  string `json:"route"`
	Status int    `json:"status"`
	// Duration is in nanoseconds.
	Duration int64  `json:"duration"`
	Error    string `json:"error,omitempty"`
}
