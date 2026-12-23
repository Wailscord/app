package updates

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
)

const desktopCore = "discord_desktop_core"

func PinnedArchives() map[string]string {
	return map[string]string{
		"app.asar":  "90890be1beb65882c9b1aee27a2ea6f537b03c1c56496a378c6929ab95b588be",
		"core.asar": "97d8d9a98ca939c592ce6595943b9e26b662e5303d3f1b425cbf923cd6ee16ef",
	}
}

func (in *installedCheck) readArchives(app string) {
	sameHost := in.HostVersion == in.pinned.HostVersion
	root, err := os.OpenRoot(app)
	if err != nil {
		in.problem("Could not open the installed Discord archives", sameHost && len(in.pinned.Archives) > 0)
		return
	}
	defer root.Close()
	read := func(path string) {
		digest, err := archiveDigest(root, path)
		if errors.Is(err, fs.ErrNotExist) {
			return
		}
		name := filepath.Base(path)
		if err != nil {
			in.problem("Could not read the installed Discord "+name, sameHost && in.pinned.Archives[name] != "" && in.comparableArchive(name, in.pinned))
			return
		}
		if in.Archives == nil {
			in.Archives = make(map[string]string, 2)
		}
		in.Archives[name] = digest
	}
	read("Discord.app/Contents/Resources/app.asar")
	if version := in.Modules[desktopCore]; version > 0 {
		read(filepath.Join("modules", desktopCore+"-"+strconv.Itoa(version), desktopCore, "core.asar"))
	}
}

func archiveDigest(root *os.Root, path string) (string, error) {
	st, err := root.Lstat(path)
	if err != nil {
		return "", err
	}
	if !st.Mode().IsRegular() || st.Size() > 64<<20 {
		return "", errors.New("expected a regular file no larger than 64 MiB")
	}
	f, err := root.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(f, st.Size()+1))
	if err != nil {
		return "", err
	}
	if n != st.Size() {
		return "", errors.New("file size changed during the check")
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func (in *Installed) comparableArchive(name string, pinned *Target) bool {
	return name != "core.asar" || in.Modules[desktopCore] == pinned.Modules[desktopCore].Version
}

func (s *Status) compareArchives() {
	in := s.Installed
	if in == nil || in.HostVersion != s.Pinned.HostVersion {
		return
	}
	for name, hash := range in.Archives {
		if !in.comparableArchive(name, &s.Pinned) {
			continue
		}
		if pinned := s.Pinned.Archives[name]; pinned != "" && pinned != hash {
			s.ArchiveChanges = append(s.ArchiveChanges, name)
		}
	}
	slices.Sort(s.ArchiveChanges)
}
