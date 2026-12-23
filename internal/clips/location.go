package clips

import (
	"cmp"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"syscall"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	locationFile = ".location"
	maxFolder    = 4096
)

var ErrFolder = errors.New("your clips folder isn't available. Reconnect its disk or choose another folder")

var (
	errTarget  = errors.New("clips can't be saved in that folder")
	errShared  = errors.New("that folder can't keep your clips private. Choose a folder on another disk")
	errCrowded = fmt.Errorf("that folder already has clips, and a gallery holds up to %d. Delete some first", maxClips)
)

type Location struct {
	Folder  string `json:"folder"`
	Chosen  bool   `json:"chosen"`
	Missing bool   `json:"missing"`
}

func galleryName(account snowflake.ID) string { return "Wailscord Clips " + account.String() }

func (s *Store) folder() (string, error) {
	if _, err := s.root.Lstat(locationFile); errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	f, size, err := s.openFile(locationFile)
	if err != nil {
		return "", ErrFolder
	}
	defer f.Close()
	if size > maxFolder {
		return "", ErrFolder
	}
	data, err := io.ReadAll(f)
	if err != nil || !filepath.IsAbs(string(data)) {
		return "", ErrFolder
	}
	return string(data), nil
}

func (s *Store) setFolder(folder string) error {
	if folder == "" {
		if err := s.root.Remove(locationFile); err != nil && !errors.Is(err, os.ErrNotExist) {
			return errStore
		}
		return nil
	}
	name := ".move-" + rand.Text()
	if err := s.create(name, []byte(folder)); err != nil {
		return err
	}
	if err := s.root.Rename(name, locationFile); err != nil {
		s.root.Remove(name)
		return storeError(err)
	}
	return nil
}

func (s *Store) sync() error {
	if runtime.GOOS == "windows" {
		return nil
	}
	dir, err := s.root.Open(".")
	if err != nil {
		return errStore
	}
	defer dir.Close()
	if err := dir.Sync(); err != nil && !errors.Is(err, errors.ErrUnsupported) && !errors.Is(err, syscall.EINVAL) {
		return storeError(err)
	}
	return nil
}

func Locate(dataDir string, account snowflake.ID) (Location, error) {
	home, err := openHome(dataDir, account)
	if err != nil {
		return Location{}, err
	}
	defer home.Close()
	folder, err := home.folder()
	if err == nil && folder == "" {
		return Location{Folder: home.root.Name()}, nil
	}
	if err == nil {
		var s *Store
		if s, err = openGallery(folder, galleryName(account), account); err == nil {
			s.Close()
		}
	}
	return Location{Folder: folder, Chosen: true, Missing: err != nil}, nil
}

func Move(dataDir string, account snowflake.ID, folder string, check func() error) error {
	home, err := openHome(dataDir, account)
	if err != nil {
		return err
	}
	defer home.Close()
	src, err := Open(dataDir, account)
	switch {
	case err == nil:
		defer src.Close()
	case !errors.Is(err, ErrFolder):
		return err
	}
	if folder == dataDir || folder == home.root.Name() {
		folder = ""
	}
	if filepath.Base(folder) == galleryName(account) {
		folder = filepath.Dir(folder)
	}
	dst, created, err := openTarget(dataDir, folder, account)
	if err != nil {
		return err
	}
	defer dst.Close()
	var copied []LocalClip
	if src != nil {
		copied, err = src.copyTo(dst, check)
	}
	if err == nil {
		err = check()
	}
	if err == nil {
		err = home.setFolder(folder)
	}
	if err != nil {
		dst.discard(copied, created)
		return err
	}
	if src != nil && home.sync() == nil {
		src.discard(copied, src.key != home.key && src.key != dst.key)
	}
	return nil
}

func openTarget(dataDir, folder string, account snowflake.ID) (dst *Store, created bool, err error) {
	if folder == "" {
		dst, err = openHome(dataDir, account)
		return dst, false, err
	}
	dir := filepath.Join(folder, galleryName(account))
	err = os.Mkdir(dir, 0700)
	created = err == nil
	if err != nil && !errors.Is(err, os.ErrExist) {
		if errors.Is(storeError(err), errFull) {
			return nil, false, errFull
		}
		return nil, false, errTarget
	}
	if info, statErr := os.Lstat(dir); statErr == nil && info.IsDir() && !private(info) {
		err = errShared
	} else if dst, err = openGallery(folder, galleryName(account), account); errors.Is(err, errStore) {
		err = errTarget
	}
	if err != nil && created {
		os.Remove(dir)
	}
	return dst, created, err
}

func (s *Store) copyTo(dst *Store, check func() error) (copied []LocalClip, err error) {
	list, err := s.List()
	if err != nil {
		return nil, err
	}
	held, err := dst.ids()
	if err != nil {
		return nil, err
	}
	total := len(held)
	for _, clip := range list {
		if !slices.Contains(held, clip.ID) {
			total++
		}
	}
	if total > maxClips {
		return nil, errCrowded
	}
	for _, clip := range list {
		if err := check(); err != nil {
			return copied, err
		}
		added, err := s.copyClip(dst, clip)
		if err != nil {
			return copied, err
		}
		if added {
			copied = append(copied, clip)
		}
	}
	if _, err := s.ids(); err != nil {
		return copied, err
	}
	return copied, dst.sync()
}

func (s *Store) copyClip(dst *Store, clip LocalClip) (added bool, err error) {
	name := clip.ID + ".clip"
	_, err = dst.root.Lstat(name)
	added = errors.Is(err, os.ErrNotExist)
	if !added {
		old, err := dst.load(clip.ID, nil, headerOnly)
		if err != nil {
			return false, errTarget
		}
		if old.Revision >= clip.Revision {
			return false, nil
		}
	}
	c, err := s.load(clip.ID, &clip.Revision, allParts)
	if err != nil {
		label := cmp.Or(clip.Title, "from "+time.UnixMilli(clip.CreatedAt).Format("January 2, 2006 at 15:04"))
		return false, fmt.Errorf("the clip %s can't be read, so nothing was moved", label)
	}
	temp := ".move-" + rand.Text()
	if err := dst.stage(temp, &c); err != nil {
		return false, err
	}
	if err := dst.root.Rename(temp, name); err != nil {
		dst.root.Remove(temp)
		return false, storeError(err)
	}
	return added, nil
}

func (s *Store) discard(clips []LocalClip, directory bool) {
	for _, clip := range clips {
		if s.CheckRevision(clip.ID, clip.Revision) == nil {
			s.root.Remove(clip.ID + ".clip")
		}
	}
	if !directory {
		return
	}
	dir, err := s.root.Open(".")
	if err != nil {
		return
	}
	defer dir.Close()
	if names, err := dir.Readdirnames(-1); err == nil && slices.Equal(names, []string{".integrity"}) {
		s.root.Remove(".integrity")
		os.Remove(s.root.Name())
	}
}
