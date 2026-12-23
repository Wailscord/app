//go:build linux && !android

package app

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/xdg"
)

const (
	linkEntry          = "io.github.wailscord.links.desktop"
	previousHandlerKey = "X-Wailscord-Previous"
)

// myoo-ignore: go-error-string-format
var errDiscordLinks = errors.New("Linux didn't change which app opens Discord links.")

func installedProgram() (program string, portable bool, err error) {
	if program = os.Getenv("APPIMAGE"); program != "" {
		return program, true, nil
	}
	program, err = os.Executable()
	return program, false, err
}

func claimDiscordLinks(claim bool) error {
	program, portable, err := installedProgram()
	if err != nil {
		return err
	}
	return updateLinkEntry(program, portable, claim)
}

func updateLinkEntry(program string, portable, claim bool) error {
	path := filepath.Join(xdg.DataHome(), "applications", linkEntry)
	raw, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	exists := err == nil
	if !claim && !portable && !exists {
		return nil
	}
	previous := xdg.Section(string(raw), "Desktop Entry")[previousHandlerKey]
	current := xdg.SchemeHandler("discord")
	if !claim && current == linkEntry && previous != "" {
		if err := xdg.SetSchemeHandler("discord", previous); err != nil {
			return errDiscordLinks
		}
	}
	if !claim && !portable {
		return os.Remove(path)
	}
	var schemes []string
	if portable {
		schemes = append(schemes, "wailscord")
	}
	if claim {
		schemes = append(schemes, "discord")
		if current != linkEntry {
			previous = current
		}
	} else {
		previous = ""
	}
	if entry := renderLinkEntry(program, previous, schemes); entry != string(raw) {
		if err := storage.WriteAtomic(path, []byte(entry), 0o644); err != nil {
			return err
		}
	}
	for _, scheme := range schemes {
		if xdg.SchemeHandler(scheme) == linkEntry {
			continue
		}
		if err := xdg.SetSchemeHandler(scheme, linkEntry); err != nil {
			return errDiscordLinks
		}
	}
	return nil
}

func renderLinkEntry(program, previous string, schemes []string) string {
	var b strings.Builder
	b.WriteString("[Desktop Entry]\nType=Application\nName=" + appName + "\nNoDisplay=true\nIcon=io.github.wailscord\n")
	b.WriteString("Exec=" + xdg.QuoteExec(program) + " %u\nMimeType=")
	for _, scheme := range schemes {
		b.WriteString("x-scheme-handler/" + scheme + ";")
	}
	b.WriteString("\n")
	if previous != "" {
		b.WriteString(previousHandlerKey + "=" + previous + "\n")
	}
	return b.String()
}
