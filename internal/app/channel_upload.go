package app

import (
	"context"
	"encoding/json/v2"
	"errors"
	"io"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ChannelUpload struct {
	Account  snowflake.ID             `json:"account_id"`
	Session  string                   `json:"session_id"`
	Audience state.GameInviteAudience `json:"audience"`
	Kind     string                   `json:"kind"`
	Input    string                   `json:"input,omitempty"`
	Files    []rest.AttachmentFile    `json:"files"`
}

func (u *ChannelUpload) UnmarshalJSON(data []byte) error {
	type input ChannelUpload
	var decoded input
	if len(data) > 2<<20 || json.Unmarshal(data, &decoded, json.RejectUnknownMembers(true)) != nil {
		return errAttachment
	}
	*u = ChannelUpload(decoded)
	return nil
}

func (s *AppService) OpenAttachmentInput(ctx context.Context, account snowflake.ID, session string, channel snowflake.ID, size int64, document string) (string, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return "", err
	}
	login, err := s.c.sess.BeginGameCommand(account, session)
	if err != nil {
		return "", errAttachment
	}
	lifetime := s.c.app.Load().Context()
	if hasNativeDocument {
		doc, _, ok := s.paymentSDK.authorizeDocument(window, document)
		if !ok || paymentSDKDocumentValid(ctx, doc) != nil {
			return "", errAttachment
		}
		lifetime = doc.lifetime
	}
	return s.inputs.open(lifetime, uploadScope{account, session, channel, document}, size, login.Current)
}

func (s *AppService) WriteAttachmentChunk(ctx context.Context, id string, offset int64, data, document string) error {
	if _, err := s.paymentMainWindow(ctx); err != nil {
		return err
	}
	p := s.inputs.get(id, document)
	if p == nil {
		return errAttachment
	}
	return p.write(ctx, offset, data)
}

func (s *AppService) CancelAttachmentInput(ctx context.Context, id, document string) {
	if _, err := s.paymentMainWindow(ctx); err != nil {
		return
	}
	if p := s.inputs.get(id, document); p != nil {
		p.cancel()
	}
}

type ChannelUploadResult struct {
	Attachments []rest.Attachment `json:"attachments,omitempty"`
	Code        int               `json:"code,omitempty"`
}

func (s *AppService) UploadAttachments(ctx context.Context, channel snowflake.ID, in ChannelUpload, document string) (ChannelUploadResult, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return ChannelUploadResult{}, err
	}
	largest, total, ok := rest.AttachmentSizes(in.Files, in.Input != "")
	if !ok || channel == 0 || in.Kind == "voice" && len(in.Files) != 1 {
		return ChannelUploadResult{}, errAttachment
	}
	login, err := s.c.sess.BeginGameCommand(in.Account, in.Session)
	if err != nil {
		return ChannelUploadResult{}, errAttachment
	}
	ctx, cancel := context.WithTimeout(ctx, time.Hour)
	defer cancel()
	var doc *paymentSDKDocument
	if hasNativeDocument {
		s.watchPaymentSDKHosts()
		doc, _, ok = s.paymentSDK.authorizeDocument(window, document)
		if !ok {
			return ChannelUploadResult{}, errAttachment
		}
		stop := context.AfterFunc(doc.lifetime, cancel)
		defer stop()
	}
	st := s.c.sess.State()
	check := func() error {
		if ctx.Err() != nil || !login.Current() || doc != nil && paymentSDKDocumentValid(ctx, doc) != nil ||
			!st.CanUploadAttachments(in.Account, in.Session, channel, in.Audience, in.Kind, largest, total) {
			return errAttachment
		}
		return nil
	}
	var source io.Reader
	if in.Input != "" {
		p := s.inputs.claim(in.Input, uploadScope{in.Account, in.Session, channel, document}, total, cancel)
		if p == nil {
			return ChannelUploadResult{}, errAttachment
		}
		defer p.cancel()
		stop := context.AfterFunc(ctx, p.cancel)
		defer stop()
		p.check = check
		source = p
	}
	out, err := login.REST.UploadFiles(ctx, channel, in.Files, source, check)
	if check() != nil {
		return ChannelUploadResult{}, errAttachment
	}
	if refused, ok := errors.AsType[*httpx.APIError](err); ok && refused.Code != 0 {
		return ChannelUploadResult{Code: refused.Code}, nil
	}
	if err != nil {
		return ChannelUploadResult{}, errAttachment
	}
	return ChannelUploadResult{Attachments: out}, nil
}
