package app

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	jsonv2 "encoding/json/v2"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"net/url"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
)

const activityImageLimit = 10 << 20

type mainActivityImage struct {
	ctx    context.Context
	cancel context.CancelFunc
	url    string
}

func (r *mainActivityRPC) requestImage(cmd mainActivityCommand) []activityPacket {
	if !r.authorized() {
		return []activityPacket{cmd.reply(mainActivityError{4009, "Activity authorization required."})}
	}
	if cmd.Event != "" || !cmd.noArgs() {
		return []activityPacket{cmd.reply(mainActivityError{4000, "This command does not accept arguments or events."})}
	}
	h := r.host
	ctx, cancel := r.reviewContext()
	event := MainActivityEvent{Type: "imageUpload", RequestID: rand.Text()}
	d := h.beginDecision(ctx, event)
	if d == nil {
		cancel()
		return []activityPacket{cmd.reply(mainActivityError{4002, "The activity is not visible."})}
	}
	go func() {
		defer h.finishDecision()
		approved := h.present(ctx, d, event)
		cancel()
		var result any = mainActivityError{1000, "Image upload canceled or unavailable."}
		if approved && d.image.url != "" {
			result = map[string]string{"image_url": d.image.url}
		}
		if !h.post(cmd.reply(result)) {
			h.lease.revoke()
		}
	}()
	return nil
}

func (s *AppService) UploadMainActivityImage(ctx context.Context, id, requestID, data, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	return h.uploadImage(ctx, requestID, data)
}

func selectedActivityImage(data string) (rest.MultipartFile, error) {
	if len(data) > base64.StdEncoding.EncodedLen(activityImageLimit) {
		return rest.MultipartFile{}, errors.New("image exceeds 10 MB")
	}
	file, err := activityImageFile(UploadFile{Data: data})
	if err != nil {
		return rest.MultipartFile{}, err
	}
	return validateActivityImage(file)
}

func validateActivityImage(file rest.MultipartFile) (rest.MultipartFile, error) {
	config, format, err := image.DecodeConfig(bytes.NewReader(file.Data))
	if err != nil || len(file.Data) > activityImageLimit || config.Width <= 0 || config.Height <= 0 ||
		config.Width > 32_000_000/config.Height || file.ContentType != "image/"+format {
		return rest.MultipartFile{}, errors.New("invalid activity image")
	}
	file.Filename = "image." + format
	return file, nil
}

func uploadedActivityURL(raw []byte) string {
	var response struct {
		Attachment struct {
			URL string `json:"url"`
		} `json:"attachment"`
	}
	if jsonv2.Unmarshal(raw, &response) != nil {
		return ""
	}
	if activityImageURL(response.Attachment.URL) == nil {
		return ""
	}
	return response.Attachment.URL
}

func activityImageURL(raw string) *url.URL {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host != "cdn.discordapp.com" && u.Host != "media.discordapp.net" ||
		strings.Contains(raw, "#") || strings.Trim(u.Path, "/") == "" || activityWebURL(raw) != raw {
		return nil
	}
	return u
}

func (h *mainActivityHost) uploadImage(ctx context.Context, requestID, data string) error {
	h.layoutMu.Lock()
	d := h.pending
	if d == nil || d.id != requestID || d.answered || d.image == nil || d.image.cancel != nil || d.image.ctx.Err() != nil || ctx.Err() != nil || !h.lease.valid() {
		h.layoutMu.Unlock()
		return errors.New("activity image request expired")
	}
	call, cancel := context.WithTimeout(d.image.ctx, time.Minute)
	d.image.cancel = cancel
	h.layoutMu.Unlock()
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	file, err := selectedActivityImage(data)
	var result string
	if err == nil && call.Err() == nil && ctx.Err() == nil && h.lease.valid() {
		raw, err := h.rest.UploadEmbeddedActivityImage(call, h.app.ID, h.location.channelID, file)
		if err == nil {
			result = uploadedActivityURL(raw)
		}
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.pending != d || d.answered {
		return context.Canceled
	}
	d.answered = true
	if call.Err() != nil || ctx.Err() != nil || !h.lease.valid() || result == "" {
		d.answer <- false
		return errors.New("could not upload this Activity image")
	}
	d.image.url = result
	d.answer <- true
	return nil
}
