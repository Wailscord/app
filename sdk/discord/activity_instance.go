package discord

import (
	"encoding/json"

	"github.com/Wailscord/app/sdk/snowflake"
)

// ActivityInstance is the body of EMBEDDED_ACTIVITY_UPDATE_V2 and each entry
// in a guild's activity_instances. An empty participant list removes the entry.
type ActivityInstance struct {
	ApplicationID snowflake.ID `json:"application_id"`
	InstanceID    string       `json:"composite_instance_id"`
	LaunchID      string       `json:"launch_id"`
	Location      struct {
		ID        string       `json:"id"`
		Kind      string       `json:"kind"`
		ChannelID snowflake.ID `json:"channel_id,omitempty"`
		GuildID   snowflake.ID `json:"guild_id,omitempty"`
		MessageID snowflake.ID `json:"message_id,omitempty"`
	} `json:"location"`
	Participants []struct {
		UserID    snowflake.ID    `json:"user_id"`
		SessionID string          `json:"session_id"`
		Nonce     string          `json:"nonce,omitempty"`
		Member    json.RawMessage `json:"member,omitempty"`
	} `json:"participants"`
	Classification json.RawMessage `json:"content_classification,omitempty"`
}
