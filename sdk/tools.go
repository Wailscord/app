package sdk

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"

	"github.com/Wailscord/app/sdk/snowflake"
)

// Tool declares something an AI agent can do through an extension. The MCP extension reads the declaration, checks
// the agent's access to every reference and passes the call on.
type Tool struct {
	// Name is unique within the extension. Agents see it with the extension's ID in front.
	Name        string    `json:"name"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Class       ToolClass `json:"class"`
	// Input is the JSON Schema of the arguments. It must describe an object.
	Input json.RawMessage `json:"input,omitempty"`
	// Frontend sends the calls to the frontend instead of the backend.
	Frontend bool `json:"frontend,omitempty"`
	// References name the arguments that point at Discord objects.
	References []ToolReference `json:"references,omitempty"`
}

// ToolClass says what a tool can change.
type ToolClass string

// Tool classes.
const (
	ToolRead        ToolClass = "read"
	ToolWrite       ToolClass = "write"
	ToolDestructive ToolClass = "destructive"
)

// ToolAccess is the access to an object that a tool needs.
type ToolAccess string

// Kinds of access. Write is what a member does in a channel, and manage is what a moderator does.
const (
	AccessRead   ToolAccess = "read"
	AccessWrite  ToolAccess = "write"
	AccessManage ToolAccess = "manage"
)

// ToolReference names the argument that contains an object's ID, or its IDs in the order [State.Lookup] takes them.
type ToolReference struct {
	Argument string `json:"argument"`
	// Kind is the type of the object. If another argument contains the type, name that argument in KindFrom and leave
	// Kind out.
	Kind     Entity `json:"kind,omitempty"`
	KindFrom string `json:"kindFrom,omitempty"`
	// Access defaults to read.
	Access ToolAccess `json:"access,omitempty"`
}

// ToolCall is a call the agent may make.
type ToolCall struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
	// Targets are the referenced objects in the order of the declaration. An absent argument has no target.
	Targets []ToolTarget `json:"targets,omitempty"`
	// Login is set if the caller tied the call to a sign-in. The context of the tool is tied to it too.
	Login *Login `json:"login,omitempty"`
}

// ToolTarget is an object the agent may use, with what the check found out about it.
type ToolTarget struct {
	Kind Entity         `json:"kind"`
	IDs  []snowflake.ID `json:"ids"`
	// GuildID is the server that owns an emoji or sticker.
	GuildID snowflake.ID `json:"guildId,omitzero"`
	// ChannelID is the channel of an event, or zero if it takes place elsewhere.
	ChannelID snowflake.ID `json:"channelId,omitzero"`
	// ApplicationID is the app assigned to a channel.
	ApplicationID snowflake.ID `json:"applicationId,omitzero"`
	// HistoryDenied means the agent may see the channel but not its messages.
	HistoryDenied bool `json:"historyDenied,omitempty"`
	// DM means the channel is a DM or group DM.
	DM bool `json:"dm,omitempty"`
}

// ToolFunc runs a tool declared in the manifest.
type ToolFunc func(ctx context.Context, call ToolCall) (any, error)

// ToolProvider is a running extension with tools.
type ToolProvider struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Tools []Tool `json:"tools"`
}

var toolName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)

var entities = []Entity{EntityUser, EntityGuild, EntityChannel, EntityMessage, EntityAttachment, EntityMember, EntityRole,
	EntityEvent, EntityStage, EntitySound, EntityEmoji, EntitySticker, EntityApplication}

func (t Tool) validate() error {
	switch {
	case !toolName.MatchString(t.Name):
		return fmt.Errorf("invalid tool name %q", t.Name)
	case t.Title == "" || t.Description == "":
		return fmt.Errorf("tool %q needs a title and a description", t.Name)
	case !slices.Contains([]ToolClass{ToolRead, ToolWrite, ToolDestructive}, t.Class):
		return fmt.Errorf("tool %q: unknown class %q", t.Name, t.Class)
	}
	var schema struct {
		Type       string                     `json:"type"`
		Properties map[string]json.RawMessage `json:"properties"`
	}
	if len(t.Input) > 0 && (json.Unmarshal(t.Input, &schema) != nil || schema.Type != "object") {
		return fmt.Errorf("tool %q: input must be the JSON Schema of an object", t.Name)
	}
	for _, r := range t.References {
		if schema.Properties[r.Argument] == nil || r.KindFrom != "" && schema.Properties[r.KindFrom] == nil {
			return fmt.Errorf("tool %q: a reference names an argument that the input lacks", t.Name)
		}
		if (r.Kind == "") == (r.KindFrom == "") || r.Kind != "" && !slices.Contains(entities, r.Kind) {
			return fmt.Errorf("tool %q: reference %q needs a known kind or kindFrom", t.Name, r.Argument)
		}
		if !slices.Contains([]ToolAccess{"", AccessRead, AccessWrite, AccessManage}, r.Access) {
			return fmt.Errorf("tool %q: unknown access %q", t.Name, r.Access)
		}
	}
	return nil
}
