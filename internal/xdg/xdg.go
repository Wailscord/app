package xdg

import (
	"cmp"
	"os"
	"path/filepath"
	"strings"
)

func home(name, fallback string) string {
	if dir := os.Getenv(name); filepath.IsAbs(dir) {
		return dir
	}
	user, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(user, fallback)
}

func DataHome() string { return home("XDG_DATA_HOME", ".local/share") }

func ConfigHome() string { return home("XDG_CONFIG_HOME", ".config") }

func DataDirs() []string {
	return append([]string{DataHome()}, filepath.SplitList(cmp.Or(os.Getenv("XDG_DATA_DIRS"), "/usr/local/share:/usr/share"))...)
}

func configDirs() []string {
	return append([]string{ConfigHome()}, filepath.SplitList(cmp.Or(os.Getenv("XDG_CONFIG_DIRS"), "/etc/xdg"))...)
}

func Section(file, name string) map[string]string {
	values := map[string]string{}
	inside := false
	for line := range strings.Lines(file) {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "[") {
			inside = line == "["+name+"]"
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if inside && ok && !strings.HasPrefix(line, "#") {
			values[strings.TrimSpace(key)] = strings.TrimSpace(value)
		}
	}
	return values
}

func SchemeHandler(scheme string) string {
	mime := "x-scheme-handler/" + scheme
	for _, file := range handlerFiles() {
		raw, err := os.ReadFile(file.path)
		if err != nil {
			continue
		}
		for id := range strings.SplitSeq(Section(string(raw), file.section)[mime], ";") {
			if id != "" && installed(id) {
				return id
			}
		}
	}
	return ""
}

type handlerFile struct{ path, section string }

func handlerFiles() []handlerFile {
	const defaults = "Default Applications"
	var files []handlerFile
	dirs := configDirs()
	for _, dir := range DataDirs() {
		dirs = append(dirs, filepath.Join(dir, "applications"))
	}
	for _, dir := range dirs {
		for desktop := range strings.SplitSeq(strings.ToLower(os.Getenv("XDG_CURRENT_DESKTOP")), ":") {
			if desktop != "" {
				files = append(files, handlerFile{filepath.Join(dir, desktop+"-mimeapps.list"), defaults})
			}
		}
		files = append(files, handlerFile{filepath.Join(dir, "mimeapps.list"), defaults})
	}
	for _, dir := range dirs {
		files = append(files, handlerFile{filepath.Join(dir, "mimeapps.list"), "Added Associations"})
	}
	for _, dir := range DataDirs() {
		files = append(files, handlerFile{filepath.Join(dir, "applications", "mimeinfo.cache"), "MIME Cache"})
	}
	return files
}

func installed(id string) bool {
	for _, dir := range DataDirs() {
		if _, err := os.Stat(filepath.Join(dir, "applications", id)); err == nil {
			return true
		}
	}
	return false
}
