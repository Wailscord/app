package app

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const maxSoundBytes = 512 << 10

func (s *DiscordService) SaveSound(ctx context.Context, accountID, guildID, soundID snowflake.ID) (bool, error) {
	if accountID == 0 || guildID == 0 || soundID == 0 {
		return false, errors.New("invalid sound identifiers")
	}
	app := s.c.app.Load()
	if app == nil {
		return false, errors.New("save dialog unavailable")
	}
	prompt := func(name string) (string, error) {
		return saveDialog(app, name, "Save sound")
	}
	return s.c.sess.WithSound(ctx, accountID, guildID, func(ctx context.Context, check func() error) (bool, error) {
		return saveSound(ctx, soundID, check, prompt, s.c.sess.HTTP().FetchPublic)
	})
}

func saveSound(ctx context.Context, soundID snowflake.ID, check func() error, prompt func(string) (string, error), fetch func(context.Context, *url.URL) (*http.Response, error)) (bool, error) {
	id := soundID.String()
	u := &url.URL{Scheme: "https", Host: "cdn.discordapp.com", Path: "/soundboard-sounds/" + id}
	request, cancel := context.WithTimeout(ctx, 30*time.Second)
	resp, err := fetch(request, u)
	if err != nil {
		cancel()
		return false, errors.New("could not download sound")
	}
	data, ext, err := readSound(resp)
	closeErr := resp.Body.Close()
	cancel()
	if err != nil || closeErr != nil {
		return false, errors.Join(err, closeErr)
	}
	if err := check(); err != nil {
		return false, err
	}
	dst, err := prompt(id + ext)
	if err != nil || dst == "" {
		return false, err
	}
	if err := writeDownload(ctx, dst, int64(len(data)), io.NopCloser(bytes.NewReader(data)), check); err != nil {
		return false, err
	}
	return true, nil
}

func readSound(resp *http.Response) ([]byte, string, error) {
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("sound download returned HTTP %d", resp.StatusCode)
	}
	if resp.Header.Get("Content-Range") != "" || resp.ContentLength == 0 || resp.ContentLength > maxSoundBytes {
		return nil, "", errors.New("invalid sound size")
	}
	mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil {
		return nil, "", errors.New("invalid sound content type")
	}
	var ext string
	switch mediaType {
	case "audio/mpeg", "audio/mpeg3":
		ext = ".mp3"
	case "audio/ogg":
		ext = ".ogg"
	default:
		return nil, "", errors.New("unsupported sound content type")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxSoundBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxSoundBytes || resp.ContentLength >= 0 && int64(len(data)) != resp.ContentLength {
		return nil, "", errors.New("invalid or incomplete sound download")
	}
	return data, ext, nil
}
