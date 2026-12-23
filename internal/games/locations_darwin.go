//go:build darwin && !ios

package games

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"golang.org/x/sys/unix"
)

const primaryLocation = "/Applications/DiscordGames"

type InstallLocation struct {
	Path    string `json:"path"`
	Label   string `json:"label,omitempty"`
	Default bool   `json:"isDefault"`
}

type DiskSpace struct {
	TotalKB     uint64 `json:"totalKB"`
	AvailableKB uint64 `json:"availableKB"`
}

type locationSettings struct {
	Revision uint64            `json:"revision"`
	Folders  []InstallLocation `json:"folders"`
}

type InstallLocations struct {
	Revision uint64            `json:"revision"`
	Folders  []InstallLocation `json:"folders"`
	Space    []*DiskSpace      `json:"space"`
}

type LocationEdit struct {
	Revision uint64 `json:"revision"`
	Kind     string `json:"kind"`
	Index    int    `json:"index"`
	Label    string `json:"label"`
	Default  bool   `json:"isDefault"`
}

func diskSpace(path string) *DiskSpace {
	info, err := os.Stat(path)
	if path == primaryLocation && errors.Is(err, fs.ErrNotExist) {
		path = filepath.Dir(path)
		info, err = os.Stat(path)
	}
	if err != nil || !info.IsDir() {
		return nil
	}
	var stat unix.Statfs_t
	if unix.Statfs(path, &stat) != nil || stat.Blocks == 0 || stat.Bsize == 0 {
		return nil
	}
	block := uint64(stat.Bsize)
	return &DiskSpace{TotalKB: stat.Blocks * block / 1024, AvailableKB: min(stat.Blocks, stat.Bavail) * block / 1024}
}

var errLocation = errors.New("installation location unavailable")
var errDuplicate = errors.New("location already listed")

func (s *locationSettings) apply(e LocationEdit, picked string) error {
	if e.Revision != s.Revision {
		return errors.New("installation locations changed")
	}
	if e.Kind == "add" {
		if slices.ContainsFunc(s.Folders, func(f InstallLocation) bool { return f.Path == picked }) {
			return errDuplicate
		}
		s.Folders = append(s.Folders, InstallLocation{Path: picked})
	} else {
		if e.Index < 0 || e.Index >= len(s.Folders) {
			return errLocation
		}
		row := &s.Folders[e.Index]
		switch e.Kind {
		case "remove":
			if row.Default {
				return errors.New("cannot remove the default installation location")
			}
			s.Folders = slices.Delete(s.Folders, e.Index, e.Index+1)
		case "update":
			if label := strings.TrimSpace(e.Label); label != "" {
				if !validName(label) {
					return errors.New("invalid installation location name")
				}
				row.Label = label
			}
			if e.Default {
				for i := range s.Folders {
					s.Folders[i].Default = i == e.Index
				}
			}
		default:
			return errLocation
		}
	}
	s.Revision++
	return nil
}

func (l *Library) Locations(edit *LocationEdit, pick func() (string, error), validate func() error) (InstallLocations, error) {
	valid := func() error {
		if l.closed() {
			return context.Canceled
		}
		return validate()
	}
	if err := valid(); err != nil {
		return InstallLocations{}, err
	}
	var picked string
	var measured *DiskSpace
	if edit != nil && edit.Kind == "add" {
		path, err := pick()
		if err != nil {
			return InstallLocations{}, errLocation
		}
		if err := valid(); err != nil {
			return InstallLocations{}, err
		}
		if path == "" {
			edit = nil
		} else {
			picked, err = filepath.EvalSymlinks(path)
			if err != nil || !filepath.IsAbs(picked) {
				return InstallLocations{}, errLocation
			}
			measured = diskSpace(picked)
			if measured == nil {
				return InstallLocations{}, errLocation
			}
		}
	}
	var prefs locationSettings
	var err error
	if edit == nil {
		err = l.locations.Load(&prefs)
	} else {
		err = l.locations.Update(&prefs, func() error {
			prefs.initialize()
			if err := prefs.apply(*edit, picked); err != nil {
				return err
			}
			return valid()
		})
	}
	if err != nil && !errors.Is(err, errDuplicate) {
		return InstallLocations{}, errLocation
	}
	prefs.initialize()
	space := make([]*DiskSpace, len(prefs.Folders))
	for i, folder := range prefs.Folders {
		if folder.Path == picked {
			space[i] = measured
		} else {
			space[i] = diskSpace(folder.Path)
		}
	}
	if err := valid(); err != nil {
		return InstallLocations{}, err
	}
	return InstallLocations{Revision: prefs.Revision, Folders: prefs.Folders, Space: space}, nil
}

func (s *locationSettings) initialize() {
	if len(s.Folders) == 0 {
		s.Folders = []InstallLocation{{Path: primaryLocation, Default: true}}
	}
}
