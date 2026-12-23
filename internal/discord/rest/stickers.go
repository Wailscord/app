package rest

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	MaxStickerBytes      = 512 << 10
	MaxStaffStickerBytes = 3 * MaxStickerBytes
)

type UploadStickerParams struct {
	Name        string
	Tags        string
	Description string
	File        MultipartFile
	OriginalMD5 string
}

func validStickerText(s string, limit int) bool {
	if !utf8.ValidString(s) || strings.TrimSpace(s) == "" {
		return false
	}
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
		if n > limit {
			return false
		}
	}
	return n >= 2
}

func (p UploadStickerParams) validate() error {
	if !validStickerText(p.Name, 30) {
		return errors.New("sticker name must be 2–30 characters")
	}
	if p.Description != "" && !validStickerText(p.Description, 100) {
		return errors.New("sticker description must be empty or 2–100 characters")
	}
	if strings.TrimSpace(p.Tags) == "" {
		return errors.New("sticker emoji required")
	}
	if p.OriginalMD5 != "" {
		var digest [md5.Size]byte
		if len(p.OriginalMD5) != hex.EncodedLen(md5.Size) {
			return errors.New("invalid sticker checksum length")
		}
		if _, err := hex.Decode(digest[:], []byte(p.OriginalMD5)); err != nil {
			return fmt.Errorf("invalid sticker checksum: %w", err)
		}
	}
	f := p.File
	if len(f.Data) == 0 || len(f.Data) > MaxStaffStickerBytes {
		return errors.New("sticker file must be between 1 byte and 1.5 MiB")
	}
	switch f.ContentType {
	case "image/png", "image/apng", "image/gif", "application/json":
	default:
		return errors.New("unsupported sticker file type")
	}
	name := strings.TrimSpace(f.Filename)
	if name == "" || name == "." || name == ".." || !utf8.ValidString(f.Filename) ||
		strings.ContainsAny(f.Filename, `/\`) || strings.IndexFunc(f.Filename, unicode.IsControl) >= 0 {
		return errors.New("invalid sticker filename")
	}
	return nil
}

func (c *Client) UploadSticker(ctx context.Context, guildID snowflake.ID, p UploadStickerParams) (json.RawMessage, error) {
	if guildID == 0 {
		return nil, errors.New("sticker guild id required")
	}
	if err := p.validate(); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.Grow(len(p.File.Data) + 1024)
	w := multipart.NewWriter(&buf)
	if err := w.WriteField("name", p.Name); err != nil {
		return nil, err
	}
	if err := w.WriteField("tags", p.Tags); err != nil {
		return nil, err
	}
	if err := w.WriteField("description", p.Description); err != nil {
		return nil, err
	}
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", multipart.FileContentDisposition("file", p.File.Filename))
	h.Set("Content-Type", p.File.ContentType)
	file, err := w.CreatePart(h)
	if err != nil {
		return nil, err
	}
	if _, err := file.Write(p.File.Data); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	cl := call{
		method:      http.MethodPost,
		path:        Endpoints.GuildStickerPacks(guildID.String()),
		rawBody:     buf.Bytes(),
		contentType: w.FormDataContentType(),
	}
	checksum := strings.ToLower(p.OriginalMD5)
	if checksum == "" {
		sum := md5.Sum(p.File.Data)
		checksum = hex.EncodeToString(sum[:])
	}
	cl.header = http.Header{}
	cl.header.Set("X-Discord-Original-MD5", checksum)
	return c.raw(ctx, cl)
}
