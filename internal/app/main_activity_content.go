package app

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json/v2"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/Wailscord/app/internal/discord/rest"
)

type activityContentInput struct {
	packet string
	files  []string
}

type MainActivityContent struct {
	Title       string                  `json:"title,omitempty"`
	Subtitle    string                  `json:"subtitle,omitempty"`
	ImageURL    string                  `json:"imageUrl,omitempty"`
	CustomLink  bool                    `json:"customLink"`
	Attachments []MainActivityShareFile `json:"attachments,omitempty"`
	Limit       int                     `json:"limit"`
}

type MainActivityShareFile struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Size int    `json:"size"`
}

type activityContentArgs struct {
	Content     string `json:"content"`
	Link        string `json:"link"`
	CustomID    string `json:"custom_id"`
	LinkID      string `json:"link_id"`
	ImageURL    string `json:"image_url"`
	Title       string `json:"preview_title"`
	Subtitle    string `json:"preview_subtitle"`
	Attachments []struct {
		Filename string `json:"filename"`
		Type     string `json:"content_type"`
	} `json:"attachments"`
}

func (h *mainActivityHost) contentPreview(cmd mainActivityCommand) (MainActivityEvent, []rest.MultipartFile, bool) {
	var a activityContentArgs
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &a, json.RejectUnknownMembers(true)) != nil ||
		!validDialogText(a.Content, 1000, true) || a.Title != "" && !validDialogText(a.Title, 100, false) ||
		a.Subtitle != "" && !validDialogText(a.Subtitle, 100, false) || len(a.Attachments) > 10 || len(a.Attachments) != len(cmd.files) ||
		a.ImageURL != "" && (len(a.Attachments) != 0 || activityMediaURL(a.ImageURL) == nil) ||
		a.Link != "" && (!validDialogText(a.Link, 1024, false) || activityWebURL(a.Link) != a.Link) {
		return MainActivityEvent{}, nil, false
	}
	link := h.shareURL(a.CustomID, a.LinkID)
	if link == "" {
		return MainActivityEvent{}, nil, false
	}
	if a.Link != "" {
		link = a.Link
	}
	me, ok := h.session.State().Me()
	if !ok || me.ID != h.account {
		return MainActivityEvent{}, nil, false
	}
	preview := &MainActivityContent{Title: a.Title, Subtitle: a.Subtitle, ImageURL: a.ImageURL, CustomLink: a.Link != "", Limit: 2000}
	if me.PremiumType == 2 {
		preview.Limit = 4000
	}
	message := a.Content
	if a.ImageURL != "" {
		message = a.ImageURL + "\n" + message
		if !validDialogText(message, preview.Limit, true) {
			return MainActivityEvent{}, nil, false
		}
	}
	files := make([]rest.MultipartFile, len(cmd.files))
	if len(files) != 0 {
		preview.Attachments = make([]MainActivityShareFile, len(files))
		for i, meta := range a.Attachments {
			file, ok := decodeActivityFile(meta.Filename, meta.Type, cmd.files[i], files[:i])
			cmd.files[i] = ""
			if !ok {
				return MainActivityEvent{}, nil, false
			}
			files[i] = file
			preview.Attachments[i] = MainActivityShareFile{Name: file.Filename, Type: file.ContentType, Size: len(file.Data)}
		}
	}
	return MainActivityEvent{Type: "shareContent", RequestID: rand.Text(), URL: link, Message: message, Content: preview}, files, true
}

var activityFilenameChar = regexp.MustCompile(`[^\w. -]`)

func activityFilename(raw, ext string, previous []rest.MultipartFile) string {
	if dot := strings.LastIndexByte(raw, '.'); dot >= 0 {
		raw = raw[:dot]
	}
	base := strings.TrimSpace(strings.TrimLeft(activityFilenameChar.ReplaceAllString(raw, "_"), "_. "))
	if base == "" {
		base = "attachment"
	}
	base = base[:min(len(base), 48)]
	name := base + "." + ext
	for suffix := 2; slices.ContainsFunc(previous, func(file rest.MultipartFile) bool { return file.Filename == name }); suffix++ {
		name = base + "-" + strconv.Itoa(suffix) + "." + ext
	}
	return name
}

func decodeActivityFile(name, mime, raw string, previous []rest.MultipartFile) (rest.MultipartFile, bool) {
	if !validDialogText(name, 64, false) || len(raw) > 14_000_000 {
		return rest.MultipartFile{}, false
	}
	var ext string
	switch mime {
	case "image/png", "image/gif", "image/webp", "video/mp4", "video/webm":
		_, ext, _ = strings.Cut(mime, "/")
	case "image/jpeg":
		ext = "jpg"
	default:
		return rest.MultipartFile{}, false
	}
	if strings.HasPrefix(raw, "data:") {
		prefix, body, found := strings.Cut(raw, ",")
		if !found || !strings.HasSuffix(prefix, ";base64") {
			return rest.MultipartFile{}, false
		}
		raw = body
	}
	if strings.ContainsAny(raw, " \n\t\f\r") {
		raw = strings.Map(func(r rune) rune {
			if unicode.IsSpace(r) {
				return -1
			}
			return r
		}, raw)
	}
	encoding := base64.StdEncoding
	if len(raw)%4 != 0 {
		encoding = base64.RawStdEncoding
	}
	data, err := encoding.DecodeString(raw)
	if err != nil || len(data) == 0 || len(data) > activityImageLimit {
		return rest.MultipartFile{}, false
	}
	file := rest.MultipartFile{ContentType: mime, Data: data}
	if strings.HasPrefix(mime, "image/") {
		if _, err := validateActivityImage(file); err != nil {
			return rest.MultipartFile{}, false
		}
	} else if http.DetectContentType(data) != mime {
		return rest.MultipartFile{}, false
	}
	file.Filename = activityFilename(name, ext, previous)
	return file, true
}

func (s *AppService) PreviewMainActivityAttachment(ctx context.Context, id, requestID string, index int, document string) (string, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return "", err
	}
	return h.previewAttachment(ctx, requestID, index)
}

func (h *mainActivityHost) previewAttachment(ctx context.Context, requestID string, index int) (string, error) {
	share, call, finish, err := h.startShare(ctx, requestID, false)
	if err != nil {
		return "", err
	}
	defer finish()
	if share.content == nil || index < 0 || index >= len(share.files) {
		return "", errors.New("activity attachment unavailable")
	}
	preview := activityMomentPreview(share.files[index])
	if call.Err() != nil || ctx.Err() != nil || !h.lease.valid() {
		return "", context.Canceled
	}
	return preview, nil
}
