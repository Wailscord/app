package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type SuspendedRequest struct {
	Action      string          `json:"action"`
	ViolationID snowflake.ID    `json:"violationId,omitempty"`
	Signal      int             `json:"signal,omitempty"`
	Input       string          `json:"input,omitempty"`
	Method      int             `json:"method,omitempty"`
	Vendor      json.RawMessage `json:"vendor,omitempty"`
	RequestedAt int64           `json:"requestedAt,omitempty"`
}

type SuspendedReply struct {
	Status int             `json:"status"`
	Body   json.RawMessage `json:"body,omitempty"`
}

var errSuspendedAction = errors.New("unknown request for a suspended account")

func (s *Session) Suspended(ctx context.Context, token string, r SuspendedRequest) (SuspendedReply, error) {
	method, path, body := http.MethodPost, "", any(struct {
		Token string `json:"token"`
	}{token})
	switch r.Action {
	case "standing":
		path = rest.Endpoints.SafetyHubSuspended()
	case "review":
		method, path = http.MethodPut, rest.Endpoints.SafetyHubRequestSuspendedUserReview(r.ViolationID.String())
		body = struct {
			Signal    int    `json:"signal"`
			UserInput string `json:"user_input"`
			Token     string `json:"token"`
		}{r.Signal, r.Input, token}
	case "methods":
		path = rest.Endpoints.AgeVerificationSuspendedMethodsV2()
	case "manual":
		path = rest.Endpoints.AgeVerificationSuspendedManualReview()
	case "verify":
		path = rest.Endpoints.SafetyHubRequestSuspendedAgeVerificationV2()
		body = struct {
			Token  string          `json:"token"`
			Method int             `json:"method"`
			Vendor json.RawMessage `json:"vendor"`
		}{token, r.Method, r.Vendor}
	case "check":
		path = rest.Endpoints.SafetyHubCheckSuspendedAgeVerificationV2()
		body = struct {
			Token       string `json:"token"`
			RequestedAt int64  `json:"requested_at"`
		}{token, r.RequestedAt}
	default:
		return SuspendedReply{}, errSuspendedAction
	}
	raw, err := s.rest.LoggedOut(ctx, method, path, body)
	if apiErr, ok := errors.AsType[*httpx.APIError](err); ok {
		return SuspendedReply{Status: apiErr.Status, Body: apiErr.Body}, nil
	}
	if err != nil {
		return SuspendedReply{}, err
	}
	return SuspendedReply{Status: http.StatusOK, Body: raw}, nil
}
