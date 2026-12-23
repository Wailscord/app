package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *DiscordService) OpenEmbeddedActivity(ctx context.Context, accountID snowflake.ID, sessionID string, applicationID snowflake.ID, instanceID string) (APIResponse, error) {
	if err := ctx.Err(); err != nil {
		return APIResponse{}, err
	}
	lease, err := s.c.sess.OpenEmbeddedActivity(accountID, sessionID, applicationID, instanceID)
	if err != nil {
		return response(nil, err)
	}
	raw, err := json.Marshal(struct {
		Lease string `json:"lease"`
	}{Lease: lease})
	return response(raw, err)
}

func (s *DiscordService) WaitEmbeddedActivityEnd(ctx context.Context, accountID snowflake.ID, lease string) error {
	return s.c.sess.WaitEmbeddedActivityEnd(ctx, accountID, lease)
}

func (s *DiscordService) CloseEmbeddedActivity(accountID snowflake.ID, lease string) (APIResponse, error) {
	return response(nil, s.c.sess.CloseEmbeddedActivity(accountID, lease))
}

func (s *DiscordService) VerifyEmbeddedActivityToken(ctx context.Context, accountID snowflake.ID, lease, accessToken string, testMode bool) (APIResponse, error) {
	raw, err := s.c.sess.VerifyEmbeddedActivityToken(ctx, accountID, lease, accessToken, testMode)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return APIResponse{}, err
		}
		if errors.Is(err, session.ErrActivityApplicationMismatch) {
			return APIResponse{Status: http.StatusUnauthorized, Body: json.RawMessage(`{"code":4007,"message":"Activity application does not match."}`)}, nil
		}
		return APIResponse{Status: http.StatusUnauthorized, Body: json.RawMessage(`{"code":4009,"message":"Activity authorization could not be verified."}`)}, nil
	}
	return response(raw, nil)
}

func activityQuestReply(q state.ActivityQuestInfo, enrollment bool) map[string]any {
	reply := map[string]any{"quest_id": q.ID, "enrolled_at": nil}
	if q.EnrolledAt != "" {
		reply["enrolled_at"] = q.EnrolledAt
	}
	if enrollment {
		reply["is_enrolled"] = q.EnrolledAt != ""
	} else {
		reply["external_cta_url"], reply["completed_at"] = q.Link, nil
		if q.CompletedAt != "" {
			reply["completed_at"] = q.CompletedAt
		}
	}
	return reply
}

func (s *DiscordService) ReadEmbeddedActivityQuest(ctx context.Context, account snowflake.ID, lease string, id snowflake.ID) (APIResponse, error) {
	if err := ctx.Err(); err != nil {
		return APIResponse{}, err
	}
	q, err := s.c.sess.EmbeddedActivityQuest(account, lease, id)
	if err != nil || q.ID == 0 {
		return response(nil, err)
	}
	return response(json.Marshal(activityQuestReply(q, id != 0)))
}

func (s *DiscordService) RefreshBoardTicket(ctx context.Context, account snowflake.ID, lease string) (APIResponse, error) {
	raw, err := s.c.sess.RefreshBoardTicket(ctx, account, lease)
	switch {
	case err == nil:
		return response(raw, nil)
	case errors.Is(err, session.ErrBoardTicketLimited):
		return APIResponse{Status: http.StatusTooManyRequests, Body: json.RawMessage(`{"code":4002}`)}, nil
	case errors.Is(err, session.ErrBoardTicketUnsupported):
		return APIResponse{Status: http.StatusForbidden, Body: json.RawMessage(`{"code":5012}`)}, nil
	default:
		return APIResponse{}, errors.New("activity ticket refresh failed")
	}
}

func (s *DiscordService) ReadEmbeddedActivityStore(ctx context.Context, account snowflake.ID, lease string, skus bool) (APIResponse, error) {
	return response(s.c.sess.ReadEmbeddedActivityStore(ctx, account, lease, skus))
}

func (s *DiscordService) CheckEmbeddedActivityPurchase(ctx context.Context, account snowflake.ID, lease string) error {
	return s.c.sess.CheckEmbeddedActivityPurchase(ctx, account, lease)
}

func (s *DiscordService) EmbeddedActivityReceipt(ctx context.Context, account snowflake.ID, lease string, sku snowflake.ID, ids []snowflake.ID) (APIResponse, error) {
	return response(s.c.sess.EmbeddedActivityReceipt(ctx, account, lease, sku, ids))
}

func (s *DiscordService) SubscribeBoardGrants(ctx context.Context, account snowflake.ID, lease, event string, enable bool) (string, error) {
	return s.c.sess.SubscribeBoardGrants(ctx, account, lease, event, enable)
}

func (s *DiscordService) NextBoardGrant(ctx context.Context, account snowflake.ID, lease string) (session.BoardGrantEvent, error) {
	return s.c.sess.NextBoardGrant(ctx, account, lease)
}

func activityImageFile(file UploadFile) (rest.MultipartFile, error) {
	if file.Path != "" {
		return rest.MultipartFile{}, errors.New("activity images must be selected in the web view")
	}
	data, err := base64.StdEncoding.Strict().DecodeString(file.Data)
	if err != nil || len(data) == 0 {
		return rest.MultipartFile{}, errors.New("invalid activity image")
	}
	contentType := http.DetectContentType(data)
	if contentType != "image/jpeg" && contentType != "image/png" && contentType != "image/gif" {
		return rest.MultipartFile{}, errors.New("activity images must be JPEG, PNG or GIF")
	}
	return rest.MultipartFile{Filename: file.Name, ContentType: contentType, Data: data}, nil
}

func (s *DiscordService) UploadEmbeddedActivityImage(ctx context.Context, accountID snowflake.ID, lease string, channelID snowflake.ID, file UploadFile) (APIResponse, error) {
	image, err := activityImageFile(file)
	if err != nil {
		return APIResponse{}, err
	}
	return response(s.c.sess.UploadEmbeddedActivityImage(ctx, accountID, lease, channelID, image))
}

func (s *DiscordService) PreviewEmbeddedActivityMoment(ctx context.Context, account snowflake.ID, lease, id, mediaURL string) (string, error) {
	u := activityMediaURL(mediaURL)
	if u == nil {
		return "", errors.New("invalid activity moment URL")
	}
	file, err := s.c.sess.PreviewEmbeddedActivityMoment(ctx, account, lease, id, func(call context.Context, name string) (rest.MultipartFile, string, error) {
		if !validDialogText(name, 100, false) {
			return rest.MultipartFile{}, "", errors.New("invalid activity name")
		}
		image, err := downloadActivityMoment(call, u, s.c.sess.HTTP().FetchPublic)
		return image, activityMomentCaption(name), err
	})
	if err != nil {
		return "", err
	}
	return activityMomentPreview(file), nil
}

func (s *DiscordService) SendEmbeddedActivityMoment(ctx context.Context, account snowflake.ID, lease, id string, channel snowflake.ID, audience state.GameInviteAudience) (APIResponse, error) {
	return response(nil, s.c.sess.SendEmbeddedActivityMoment(ctx, account, lease, id, channel, audience))
}

func (s *DiscordService) CloseEmbeddedActivityMoment(account snowflake.ID, lease, id string) {
	s.c.sess.CloseEmbeddedActivityMoment(account, lease, id)
}

func (s *DiscordService) SetEmbeddedActivity(ctx context.Context, accountID snowflake.ID, lease string, activity json.RawMessage) (APIResponse, error) {
	return response(s.c.sess.SetEmbeddedActivity(ctx, accountID, lease, activity))
}
