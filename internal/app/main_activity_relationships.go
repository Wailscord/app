package app

import (
	"slices"

	"github.com/Wailscord/app/internal/discord/state"
)

const (
	relationshipScope = "relationships.read"
	relationshipEvent = "RELATIONSHIP_UPDATE"
)

func (a *mainActivityApplication) relationshipsAllowed() bool {
	mask, err := a.flagMask()
	return err == nil && mask&(1<<34) == 0
}

func (r *mainActivityRPC) relationshipGrant() bool {
	return slices.Contains(r.scopes, relationshipScope) && r.host.app.relationshipsAllowed()
}

func (r *mainActivityRPC) relationshipCommand(cmd mainActivityCommand) any {
	if !r.relationshipGrant() {
		return mainActivityError{4006, "Relationship access was not authorized."}
	}
	if !cmd.noArgs() || cmd.Command == "GET_RELATIONSHIPS" && cmd.Event != "" {
		return mainActivityError{4000, "Relationship requests do not accept arguments."}
	}
	h := r.host
	denied := mainActivityError{4009, "Activity authorization required."}
	switch cmd.Command {
	case "GET_RELATIONSHIPS":
		rows := h.session.State().ActivityRelationships(h.account, h.app.ID)
		if rows == nil || !r.authorized() {
			return denied
		}
		return map[string][]state.ActivityRelationship{"relationships": rows}
	case "SUBSCRIBE":
		if r.relationships == nil {
			r.relationships = h.session.State().WatchActivityRelationships(h.account, h.app.ID)
			if r.relationships == nil {
				return denied
			}
		}
	case "UNSUBSCRIBE":
		r.stopRelationships()
	}
	return map[string]string{"evt": cmd.Event}
}

func (r *mainActivityRPC) stopRelationships() {
	if r.relationships != nil {
		r.relationships.Close()
		r.relationships = nil
	}
}

func (r *mainActivityRPC) relationshipUpdate() (activityPacket, bool) {
	if !r.authorized() || !r.relationshipGrant() {
		r.stopRelationships()
		return activityPacket{}, false
	}
	row, ok := r.relationships.Take()
	if !ok || !r.authorized() {
		return activityPacket{}, false
	}
	return activityDispatch(relationshipEvent, row), true
}
