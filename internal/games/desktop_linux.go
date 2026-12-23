//go:build linux && !android

package games

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/xdg"
)

var installed struct {
	sync.Mutex
	read  time.Time
	names map[string]string
}

func desktopNames() map[string]string {
	installed.Lock()
	defer installed.Unlock()
	if installed.names == nil || time.Since(installed.read) > time.Minute {
		installed.names, installed.read = readDesktopNames(xdg.DataDirs()), time.Now()
	}
	return installed.names
}

func readDesktopNames(dirs []string) map[string]string {
	names := map[string]string{}
	for _, dir := range dirs {
		files, _ := filepath.Glob(filepath.Join(dir, "applications", "*.desktop"))
		for _, file := range files {
			raw, err := os.ReadFile(file)
			if err != nil {
				continue
			}
			entry := xdg.Section(string(raw), "Desktop Entry")
			program := launchedProgram(entry["Exec"])
			if entry["Type"] != "Application" || entry["Name"] == "" || program == "" || names[program] != "" {
				continue
			}
			names[program] = entry["Name"]
		}
	}
	return names
}

func launchedProgram(command string) string {
	fields := strings.Fields(command)
	for i, field := range fields {
		field = strings.Trim(field, `"`)
		name := filepath.Base(field)
		switch {
		case name == "env" || strings.Contains(field, "="):
			continue
		case name == "flatpak":
			for _, option := range fields[i+1:] {
				if inner, ok := strings.CutPrefix(option, "--command="); ok {
					return filepath.Base(inner)
				}
			}
			return ""
		case name == "sh" || name == "bash" || name == "snap" || name == "java" || strings.HasPrefix(name, "python"):
			return ""
		}
		return name
	}
	return ""
}
