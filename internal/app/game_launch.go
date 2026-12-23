package app

import (
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"strings"

	"github.com/Wailscord/app/sdk/snowflake"
)

func resolveRegisteredGame(id snowflake.ID, directory string, registered func(string) bool) (string, error) {
	if id == 0 {
		return "", errors.New("application ID required")
	}
	target := "discord-" + id.String() + "://"
	if registered(target) {
		return target, nil
	}
	root, err := os.OpenRoot(directory)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer root.Close()
	file, err := root.Open(id.String() + ".json")
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, 8193))
	if err != nil {
		return "", err
	}
	if len(raw) > 8192 {
		return "", errors.New("game launch registration exceeds 8 KiB")
	}
	var registration struct {
		Command string `json:"command"`
	}
	if json.Unmarshal(raw, &registration) != nil {
		return "", errors.New("invalid game launch registration")
	}
	u, err := url.Parse(registration.Command)
	if err != nil || u.Scheme == "" || u.User != nil || strings.ContainsAny(registration.Command, "\x00\r\n") {
		return "", errors.New("invalid registered launch target")
	}
	switch strings.ToLower(u.Scheme) {
	case "javascript", "data", "wails", "wailscord":
		return "", errors.New("unsafe registered launch target")
	}
	if strings.EqualFold(u.Scheme, "file") {
		if u.Host != "" && u.Host != "localhost" {
			return "", errors.New("remote file launch targets are not supported")
		}
		if _, err := os.Stat(u.Path); err != nil {
			return "", err
		}
	}
	if !registered(registration.Command) {
		return "", nil
	}
	return registration.Command, nil
}
