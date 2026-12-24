package updates

import (
	"fmt"
	"slices"
)

func (s *Status) Changes() []string {
	changes := slices.Clone(s.Errors)
	add := func(name string, value any) { changes = append(changes, fmt.Sprint(name, " ", value)) }
	if s.HostOutdated {
		add("host", s.LatestHost)
	} else {
		if s.HostRepacked {
			add("package", s.LatestHostSHA256)
		}
		if s.NativeOutdated {
			add("native build", s.LatestNativeBuild)
		}
	}
	if s.HostRequired && (s.HostOutdated || s.HostRepacked || s.NativeOutdated || s.ModulesOutdated) {
		add("required", s.LatestHost)
	}
	if s.LocalHostAhead {
		add("host", s.Installed.HostVersion)
	}
	for _, name := range s.ModuleChanges {
		pinned, latest := s.Pinned.Modules[name], s.LatestModules[name]
		switch {
		case !s.ModulesOutdated || latest == pinned:
		case latest.Version == pinned.Version:
			add(name, latest)
		default:
			add(name, latest.Version)
		}
		if local := s.InstalledModule(name); local > pinned.Version {
			add(name, local)
		}
	}
	for _, name := range s.ArchiveChanges {
		add(name, s.Installed.Archives[name])
	}
	if v := s.RuntimeChanges.Electron; v != "" {
		add("Electron", v)
	}
	if v := s.RuntimeChanges.Chromium; v != "" {
		add("Chromium", v)
	}
	return changes
}

func (s *Status) InstalledModule(name string) int {
	if s.Installed == nil || s.Installed.HostVersion != s.Pinned.HostVersion {
		return 0
	}
	return s.Installed.Modules[name]
}
