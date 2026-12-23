package clips

import (
	"cmp"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json/v2"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"unicode"
	"unicode/utf8"
	"uuid"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	maxSize       = 64 << 20
	maxClips      = 50
	maxHeader     = 4096
	maxDurationMS = 120000
	maxEdits      = 8 << 20
)

var (
	errStore = errors.New("local clip storage unavailable")
	errClip  = errors.New("local clip unavailable or damaged")
	errInput = errors.New("invalid clip recording")
	errFull  = errors.New("the disk is full")
)

type LocalClip struct {
	ID              string `json:"id"`
	Revision        uint32 `json:"revision"`
	Title           string `json:"title,omitempty"`
	CreatedAt       int64  `json:"createdAt"`
	DurationMS      int    `json:"durationMs"`
	Size            int    `json:"size"`
	ApplicationID   string `json:"applicationId,omitempty"`
	ApplicationName string `json:"applicationName,omitempty"`
}

type LocalClipInput struct {
	DurationMS      int    `json:"durationMs"`
	ApplicationID   string `json:"applicationId,omitempty"`
	ApplicationName string `json:"applicationName,omitempty"`
	Data            string `json:"data"`
}

type Store struct {
	root    *os.Root
	account snowflake.ID
	key     [32]byte
}

func Open(dataDir string, account snowflake.ID) (*Store, error) {
	home, err := openHome(dataDir, account)
	if err != nil {
		return nil, err
	}
	folder, err := home.folder()
	if err == nil && folder == "" {
		return home, nil
	}
	defer home.Close()
	if err != nil {
		return nil, err
	}
	s, err := openGallery(folder, galleryName(account), account)
	if err != nil {
		return nil, ErrFolder
	}
	return s, nil
}

func openHome(dataDir string, account snowflake.ID) (*Store, error) {
	if account == 0 || dataDir == "" {
		return nil, errStore
	}
	name := "clips-" + account.String()
	if err := os.Mkdir(filepath.Join(dataDir, name), 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return nil, errStore
	}
	return openGallery(dataDir, name, account)
}

func openGallery(dir, name string, account snowflake.ID) (*Store, error) {
	parent, err := os.OpenRoot(dir)
	if err != nil {
		return nil, errStore
	}
	defer parent.Close()
	before, err := parent.Lstat(name)
	if err != nil || !before.IsDir() || !private(before) {
		return nil, errStore
	}
	root, err := parent.OpenRoot(name)
	if err != nil {
		return nil, errStore
	}
	s := &Store{root: root, account: account}
	after, err := root.Stat(".")
	if err != nil || !os.SameFile(before, after) {
		root.Close()
		return nil, errStore
	}
	if err := s.openKey(); err != nil {
		root.Close()
		return nil, storeError(err)
	}
	return s, nil
}

func storeError(err error) error {
	if errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		return errFull
	}
	return errStore
}

func (s *Store) Close() error { return s.root.Close() }

func private(info os.FileInfo) bool {
	return runtime.GOOS == "windows" || info.Mode().Perm()&0077 == 0
}

func (s *Store) openFile(name string) (*os.File, int64, error) {
	info, err := s.root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || !private(info) {
		return nil, 0, errClip
	}
	f, err := s.root.Open(name)
	if err != nil {
		return nil, 0, errClip
	}
	opened, err := f.Stat()
	if err != nil || !os.SameFile(info, opened) {
		f.Close()
		return nil, 0, errClip
	}
	return f, opened.Size(), nil
}

func (s *Store) openKey() error {
	const name = ".integrity"
	f, err := s.root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err == nil {
		rand.Read(s.key[:])
		_, err := f.Write(s.key[:])
		if err == nil {
			err = f.Sync()
		}
		if err := errors.Join(err, f.Close()); err != nil {
			s.root.Remove(name)
			return err
		}
		return nil
	}
	if !errors.Is(err, os.ErrExist) {
		return err
	}
	f, size, err := s.openFile(name)
	if err != nil {
		return err
	}
	defer f.Close()
	if size != int64(len(s.key)) {
		return errStore
	}
	_, err = io.ReadFull(f, s.key[:])
	return err
}

type record struct {
	LocalClip
	Account snowflake.ID
	Digest  [sha256.Size]byte
	Source  *sourceRecord `json:",omitempty"`
}

type sourceRecord struct {
	Size        int
	DurationMS  int
	Digest      [sha256.Size]byte
	EditsSize   int
	EditsDigest [sha256.Size]byte
}

type storedClip struct {
	record
	current, original, edits []byte
}

func (r *record) valid(payloadSize int64) bool {
	tag := LocalClipInput{ApplicationID: r.ApplicationID, ApplicationName: r.ApplicationName}
	if r.Size <= 0 || r.Size > maxSize || r.DurationMS < 1 || r.DurationMS > maxDurationMS || !ValidTitle(r.Title) || !tag.ValidApplication() {
		return false
	}
	if src := r.Source; src != nil {
		if r.Revision == 0 || src.Size <= 0 || src.Size > maxSize || src.DurationMS < r.DurationMS || src.DurationMS > maxDurationMS ||
			src.EditsSize < 2 || src.EditsSize > maxEdits {
			return false
		}
		payloadSize -= int64(src.Size + src.EditsSize)
	}
	return payloadSize == int64(r.Size)
}

func validID(id string) bool {
	if len(id) != 36 {
		return false
	}
	u, err := uuid.Parse(id)
	return err == nil && u.String() == id && u[6]>>4 == 4 && u[8]>>6 == 2
}

type readMode uint8

const (
	headerOnly readMode = iota
	currentOnly
	sourceOnly
	allParts
)

func (s *Store) load(id string, revision *uint32, mode readMode) (storedClip, error) {
	if !validID(id) {
		return storedClip{}, errClip
	}
	f, size, err := s.openFile(id + ".clip")
	if err != nil {
		return storedClip{}, err
	}
	defer f.Close()
	var prefix [2 + sha256.Size]byte
	if _, err := io.ReadFull(f, prefix[:]); err != nil {
		return storedClip{}, errClip
	}
	n := int(binary.BigEndian.Uint16(prefix[:]))
	if n == 0 || n > maxHeader {
		return storedClip{}, errClip
	}
	header := make([]byte, n)
	if _, err := io.ReadFull(f, header); err != nil {
		return storedClip{}, errClip
	}
	mac := hmac.New(sha256.New, s.key[:])
	mac.Write(header)
	var c storedClip
	if !hmac.Equal(mac.Sum(nil), prefix[2:]) || json.Unmarshal(header, &c.record, json.RejectUnknownMembers(true)) != nil ||
		c.ID != id || c.Account != s.account || revision != nil && c.Revision != *revision || !c.valid(size-int64(len(prefix)+n)) {
		return storedClip{}, errClip
	}
	if mode == headerOnly {
		return c, nil
	}
	if mode == sourceOnly && c.Source != nil {
		if _, err := f.Seek(int64(c.Size), io.SeekCurrent); err != nil {
			return storedClip{}, errClip
		}
	} else {
		c.current = readPart(f, c.Size, c.Digest)
		if !validMP4(c.current, c.DurationMS) {
			return storedClip{}, errClip
		}
	}
	if src := c.Source; src != nil && mode != currentOnly {
		c.original = readPart(f, src.Size, src.Digest)
		if !validMP4(c.original, src.DurationMS) {
			return storedClip{}, errClip
		}
		c.edits = readPart(f, src.EditsSize, src.EditsDigest)
		if !validEdits(c.edits) {
			return storedClip{}, errClip
		}
	}
	return c, nil
}

func readPart(f *os.File, size int, digest [sha256.Size]byte) []byte {
	data := make([]byte, size)
	if _, err := io.ReadFull(f, data); err != nil || sha256.Sum256(data) != digest {
		return nil
	}
	return data
}

func (s *Store) Read(id string, revision uint32) (LocalClip, []byte, error) {
	c, err := s.load(id, &revision, currentOnly)
	return c.LocalClip, c.current, err
}

func (s *Store) CheckRevision(id string, revision uint32) error {
	_, err := s.load(id, &revision, headerOnly)
	return err
}

func (s *Store) ids() ([]string, error) {
	dir, err := s.root.Open(".")
	if err != nil {
		return nil, errStore
	}
	defer dir.Close()
	var ids []string
	for {
		names, err := dir.Readdirnames(maxClips)
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, errStore
		}
		for _, name := range names {
			if id, ok := strings.CutSuffix(name, ".clip"); ok && validID(id) {
				ids = append(ids, id)
				if len(ids) == maxClips {
					return ids, nil
				}
			}
		}
	}
	return ids, nil
}

func (s *Store) List() ([]LocalClip, error) {
	ids, err := s.ids()
	if err != nil {
		return nil, err
	}
	out := make([]LocalClip, 0, len(ids))
	for _, id := range ids {
		if clip, err := s.load(id, nil, headerOnly); err == nil {
			out = append(out, clip.LocalClip)
		}
	}
	slices.SortFunc(out, func(a, b LocalClip) int { return cmp.Compare(b.CreatedAt, a.CreatedAt) })
	return out, nil
}

func (s *Store) Delete(id string, revision uint32, check func() error) error {
	if err := s.CheckRevision(id, revision); err != nil {
		return err
	}
	if err := check(); err != nil {
		return err
	}
	if err := s.root.Remove(id + ".clip"); err != nil {
		return errStore
	}
	return nil
}

func (in LocalClipInput) ValidApplication() bool {
	if in.ApplicationID == "" {
		return in.ApplicationName == ""
	}
	id, err := snowflake.Parse(in.ApplicationID)
	return err == nil && id != 0 && id.String() == in.ApplicationID && len(in.ApplicationName) <= 128*utf8.UTFMax && utf8.ValidString(in.ApplicationName) &&
		utf8.RuneCountInString(in.ApplicationName) <= 128 && strings.IndexFunc(in.ApplicationName, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Cf, r)
	}) < 0
}

func decodeMovie(encoded string, durationMS int) ([]byte, error) {
	if durationMS < 1 || durationMS > maxDurationMS || len(encoded) > base64.StdEncoding.EncodedLen(maxSize) || strings.ContainsAny(encoded, "\r\n") {
		return nil, errInput
	}
	data, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(data) > maxSize || !validMP4(data, durationMS) {
		return nil, errInput
	}
	return data, nil
}

func (s *Store) Save(in LocalClipInput, createdAt int64, check func() error) (LocalClip, error) {
	if !in.ValidApplication() {
		return LocalClip{}, errInput
	}
	list, err := s.ids()
	if err != nil {
		return LocalClip{}, err
	}
	if len(list) >= maxClips {
		return LocalClip{}, errors.New("local gallery full; delete a recording first")
	}
	data, err := decodeMovie(in.Data, in.DurationMS)
	if err != nil {
		return LocalClip{}, err
	}
	clip := LocalClip{ID: uuid.NewV4().String(), CreatedAt: createdAt, DurationMS: in.DurationMS, Size: len(data), ApplicationID: in.ApplicationID, ApplicationName: in.ApplicationName}
	c := storedClip{record: record{LocalClip: clip, Account: s.account, Digest: sha256.Sum256(data)}, current: data}
	return s.write(&c, check)
}

func (s *Store) create(name string, parts ...[]byte) error {
	f, err := s.root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return storeError(err)
	}
	for _, part := range parts {
		if len(part) == 0 {
			continue
		}
		if _, err = f.Write(part); err != nil {
			break
		}
	}
	if err == nil {
		err = f.Sync()
	}
	if err := errors.Join(err, f.Close()); err != nil {
		s.root.Remove(name)
		return storeError(err)
	}
	return nil
}

func (s *Store) stage(name string, c *storedClip) error {
	header, err := json.Marshal(c.record)
	if err != nil || len(header) > maxHeader {
		return errInput
	}
	mac := hmac.New(sha256.New, s.key[:])
	mac.Write(header)
	var prefix [2 + sha256.Size]byte
	binary.BigEndian.PutUint16(prefix[:], uint16(len(header)))
	return s.create(name, mac.Sum(prefix[:2]), header, c.current, c.original, c.edits)
}

func (s *Store) write(c *storedClip, check func() error) (LocalClip, error) {
	if err := check(); err != nil {
		return LocalClip{}, err
	}
	dst := c.ID + ".clip"
	name := dst
	if c.Revision != 0 {
		name = ".edit-" + rand.Text()
	}
	if err := s.stage(name, c); err != nil {
		return LocalClip{}, err
	}
	committed := false
	defer func() {
		if !committed {
			s.root.Remove(name)
		}
	}()
	if c.Revision != 0 {
		if err := s.CheckRevision(c.ID, c.Revision-1); err != nil {
			return LocalClip{}, err
		}
	}
	if err := check(); err != nil {
		return LocalClip{}, err
	}
	if c.Revision != 0 && s.root.Rename(name, dst) != nil {
		return LocalClip{}, errStore
	}
	committed = true
	return c.LocalClip, nil
}
