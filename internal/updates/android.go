package updates

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"
)

const androidVersionsURL = "https://dl.discordapp.net/apps/android/versions.json"

func (c *Checker) checkAndroid(ctx context.Context) (Status, error) {
	s := Status{Pinned: c.pinned, CheckedAt: time.Now(), Level: LevelNone}
	required, err := c.fetchAndroidMinimum(ctx)
	if err != nil {
		s.Errors = []string{err.Error()}
		return s, err
	}
	if required > c.o.VersionCode {
		s.Level, s.HostRequired, s.HostOutdated = LevelHostChanged, true, true
		s.LatestHost = fmt.Sprintf("%d.%d", required/1000, required%1000)
	}
	return s, nil
}

func (c *Checker) fetchAndroidMinimum(ctx context.Context) (int, error) {
	resp, err := c.f.Fetch(ctx, http.MethodGet, androidVersionsURL, nil, nil)
	if err != nil {
		return 0, fmt.Errorf("could not check Discord's minimum Android version: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("could not check Discord's minimum Android version: status %d", resp.StatusCode)
	}
	var versions struct {
		Minimum string `json:"discord_android_min_version"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxBody)).Decode(&versions); err != nil {
		return 0, fmt.Errorf("could not read Discord's minimum Android version: %w", err)
	}
	minimum, err := strconv.Atoi(versions.Minimum)
	if err != nil {
		return 0, fmt.Errorf("could not read Discord's minimum Android version %q", versions.Minimum)
	}
	return minimum, nil
}
