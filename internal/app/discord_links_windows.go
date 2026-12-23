package app

import (
	"errors"
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const (
	discordClass    = `Software\Classes\discord`
	discordCommand  = discordClass + `\shell\open\command`
	ownKey          = `Software\Wailscord`
	previousCommand = "PreviousDiscordCommand"
)

func claimDiscordLinks(claim bool) error {
	program, err := os.Executable()
	if err != nil {
		return err
	}
	current, err := registryString(discordCommand, "")
	if err != nil {
		return err
	}
	own := `"` + program + `" "%1"`
	if strings.EqualFold(current, own) == claim {
		return nil
	}
	if claim {
		if err := setRegistryString(ownKey, previousCommand, current); err != nil {
			return err
		}
		if err := setRegistryString(discordClass, "URL Protocol", ""); err != nil {
			return err
		}
		return setRegistryString(discordCommand, "", own)
	}
	previous, err := registryString(ownKey, previousCommand)
	if err != nil {
		return err
	}
	if previous != "" {
		return setRegistryString(discordCommand, "", previous)
	}
	return registry.DeleteKey(registry.CURRENT_USER, discordCommand)
}

func registryString(path, name string) (string, error) {
	key, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE)
	if err == nil {
		defer key.Close()
		var value string
		if value, _, err = key.GetStringValue(name); err == nil {
			return value, nil
		}
	}
	if errors.Is(err, registry.ErrNotExist) {
		return "", nil
	}
	return "", err
}

func setRegistryString(path, name, value string) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()
	return key.SetStringValue(name, value)
}
