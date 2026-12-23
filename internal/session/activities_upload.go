package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/Wailscord/app/internal/discord/rest"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) refreshActivityChannel(request *embeddedActivityRequest, channelID snowflake.ID) error {
	raw, err := request.rest.Do(request.ctx, http.MethodGet, "/channels/"+channelID.String(), nil, nil)
	if err != nil {
		return err
	}
	if !s.activityRequestCurrent(request) {
		return context.Canceled
	}
	return request.state.Apply("CHANNEL_UPDATE", raw)
}

func (s *Session) UploadEmbeddedActivityImage(ctx context.Context, accountID snowflake.ID, leaseID string, channelID snowflake.ID, image rest.MultipartFile) (json.RawMessage, error) {
	request, err := s.activityRequest(ctx, accountID, leaseID)
	if err != nil {
		return nil, err
	}
	defer request.cancel()
	s.mu.Lock()
	instance := s.embeddedActivities.instances[request.lease.instanceID]
	s.mu.Unlock()
	if channelID == 0 || instance.Location.ChannelID != channelID {
		return nil, errors.New("image upload channel does not match activity")
	}
	if err := s.refreshActivityChannel(request, channelID); err != nil {
		return nil, err
	}
	if !request.state.Permissions(0, channelID, accountID).Has(types.PermViewChannel | types.PermUseEmbeddedActivities) {
		return nil, errors.New("missing activity channel permission")
	}
	if !s.activityRequestCurrent(request) {
		return nil, context.Canceled
	}
	raw, err := request.rest.UploadEmbeddedActivityImage(request.ctx, request.lease.applicationID, channelID, image)
	if !s.activityRequestCurrent(request) {
		return nil, context.Canceled
	}
	return raw, err
}
