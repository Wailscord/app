package state

import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	libraryHidden  = 1 << 0
	libraryPrivate = 1 << 1
)

type libraryPrivacy struct {
	awaiting  bool
	authEpoch uint64
	revision  uint64
	fetched   uint64
	apps      libraryApplications
	active    map[snowflake.ID]snowflake.ID
}

type libraryApplications map[snowflake.ID][]*libraryBranch

type libraryBranch struct {
	Application struct {
		ID   snowflake.ID `json:"id"`
		Name string       `json:"name"`
	} `json:"application"`
	BranchID snowflake.ID `json:"branch_id"`
	Branch   *struct {
		ID snowflake.ID `json:"id"`
	} `json:"branch"`
	Flags    *uint32 `json:"flags"`
	TestMode *bool   `json:"isTestMode"`
	SKU      struct {
		ID               snowflake.ID `json:"id"`
		Premium          *bool        `json:"premium"`
		PreorderRelease  *string      `json:"preorder_release_at"`
		PreorderEstimate *string      `json:"preorder_approximate_release_date"`
	} `json:"sku"`
	Entitlements []libraryEntitlement `json:"entitlements"`
	added        uint64
	written      uint64
	gateway      uint64
	edited       [3]uint64
}

type libraryEntitlement struct {
	Type          int            `json:"type"`
	SKUID         snowflake.ID   `json:"sku_id"`
	ApplicationID snowflake.ID   `json:"application_id"`
	Branches      []snowflake.ID `json:"branches"`
	Deleted       bool           `json:"deleted"`
	Consumed      bool           `json:"consumed"`
	UserID        snowflake.ID   `json:"user_id"`
	GifterUserID  snowflake.ID   `json:"gifter_user_id"`
	StartsAt      time.Time      `json:"starts_at"`
	EndsAt        time.Time      `json:"ends_at"`
}

func (r *libraryBranch) valid() bool {
	return r != nil && r.Application.ID != 0 && r.BranchID != 0 && (r.Branch == nil || r.Branch.ID == r.BranchID) &&
		r.Flags != nil && r.TestMode == nil && strings.TrimSpace(r.Application.Name) != "" && r.SKU.ID != 0
}

func (apps libraryApplications) branch(app, branch snowflake.ID) *libraryBranch {
	for _, row := range apps[app] {
		if row.BranchID == branch {
			return row
		}
	}
	return nil
}

func (apps libraryApplications) put(row *libraryBranch) bool {
	id := row.Application.ID
	for i, old := range apps[id] {
		if old.BranchID == row.BranchID {
			if old.written >= row.written {
				return false
			}
			apps[id][i] = row
			return true
		}
	}
	apps[id] = append(apps[id], row)
	return true
}

func decodeLibrary(raw json.RawMessage) libraryApplications {
	var rows []*libraryBranch
	if jsonv2.Unmarshal(raw, &rows) != nil || rows == nil {
		return nil
	}
	apps := make(libraryApplications, len(rows))
	for _, row := range rows {
		if !row.valid() || !apps.put(row) {
			return nil
		}
	}
	return apps
}

func (apps libraryApplications) mergeWrites(previous libraryApplications, started, completed uint64) {
	for id, branches := range apps {
		for _, fresh := range branches {
			row := previous.branch(id, fresh.BranchID)
			if row != nil && row.gateway > started {
				continue
			}
			if row == nil || row.SKU.ID != fresh.SKU.ID {
				fresh.added = completed
				continue
			}
			fresh.added, fresh.written = row.added, row.written
			fresh.gateway, fresh.edited = row.gateway, row.edited
			for i, revision := range row.edited {
				if revision > started {
					bit := uint32(1) << i
					*fresh.Flags = *fresh.Flags&^bit | *row.Flags&bit
				}
			}
		}
	}
	for _, branches := range previous {
		for _, row := range branches {
			if row.gateway > started {
				apps.put(row)
			}
		}
	}
}

func (s *State) BeginLibraryFetch() func(json.RawMessage, error) bool {
	s.mu.Lock()
	s.library.revision++
	ready, auth, started := s.readySeq, s.library.authEpoch, s.library.revision
	s.mu.Unlock()
	return func(raw json.RawMessage, err error) bool {
		var apps libraryApplications
		if err == nil {
			apps = decodeLibrary(raw)
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		l := &s.library
		if ready != s.readySeq || auth != l.authEpoch || started < l.fetched || apps == nil && auth != 0 {
			return false
		}
		waiting := l.awaiting
		l.awaiting = false
		if apps == nil {
			return waiting
		}
		l.revision++
		apps.mergeWrites(l.apps, started, l.revision)
		l.apps, l.fetched = apps, started
		return true
	}
}

func (s *State) BeginLibraryPatch(app, branch string) func(json.RawMessage, error) bool {
	appID, _ := snowflake.Parse(app)
	branchID, _ := snowflake.Parse(branch)
	s.mu.Lock()
	s.library.revision++
	ready, auth, started := s.readySeq, s.library.authEpoch, s.library.revision
	original := s.library.apps.branch(appID, branchID)
	s.mu.Unlock()
	return func(raw json.RawMessage, err error) bool {
		var row libraryBranch
		if err != nil || jsonv2.Unmarshal(raw, &row) != nil || !row.valid() || row.Application.ID.String() != app || row.BranchID.String() != branch {
			return false
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		l := &s.library
		if ready != s.readySeq || auth != l.authEpoch {
			return false
		}
		current := l.apps.branch(appID, branchID)
		if current == nil {
			if original != nil || l.fetched != 0 {
				return false
			}
		} else if current.written >= started || current.SKU.ID != row.SKU.ID || original != nil && current.added != original.added {
			return false
		}
		l.revision++
		var before uint32
		if original != nil {
			before = *original.Flags
		}
		flags := *row.Flags
		if current != original {
			target := row.Flags
			row = *current
			*target = *current.Flags
			row.Flags = target
		} else if current != nil {
			row.added, row.gateway, row.edited = current.added, current.gateway, current.edited
		}
		for i := range row.edited {
			bit := uint32(1) << i
			if (before^flags)&bit != 0 {
				row.edited[i] = l.revision
				*row.Flags = *row.Flags&^bit | flags&bit
			}
		}
		row.written = started
		if l.apps == nil {
			l.apps = make(libraryApplications)
		}
		return l.apps.put(&row)
	}
}

func (s *State) onLibraryApplicationUpdate(raw json.RawMessage) error {
	var row libraryBranch
	if jsonv2.Unmarshal(raw, &row) != nil || !row.valid() {
		return errors.New("invalid library application")
	}
	l := &s.library
	if l.apps == nil {
		l.apps = make(libraryApplications)
	}
	l.revision++
	row.written, row.gateway = l.revision, l.revision
	l.apps.put(&row)
	return nil
}

func (apps libraryApplications) byName(name string) snowflake.ID {
	var match snowflake.ID
	name = strings.TrimSpace(name)
	for id, branches := range apps {
		for _, row := range branches {
			if strings.EqualFold(name, strings.TrimSpace(row.Application.Name)) {
				if match != 0 {
					return 0
				}
				match = id
				break
			}
		}
	}
	return match
}

func (s *State) canInstallSubscription(sku snowflake.ID) bool {
	mask, present := activePerks(&s.me)
	if present && mask&(1<<30) == 0 || !present && s.me.PremiumType != 2 {
		return false
	}
	for _, branches := range s.library.apps {
		for _, row := range branches {
			if row.SKU.ID == sku && row.SKU.Premium != nil && !*row.SKU.Premium {
				return false
			}
		}
	}
	return true
}

func (e *libraryEntitlement) covers(row *libraryBranch, user snowflake.ID) bool {
	if e.ApplicationID != row.Application.ID || e.UserID != 0 && e.UserID != user || e.SKUID == 0 ||
		e.Type <= 0 || e.Deleted || e.Type == 6 && e.GifterUserID == 0 {
		return false
	}
	if len(e.Branches) != 0 {
		return slices.Contains(e.Branches, row.BranchID)
	}
	return e.ApplicationID == row.BranchID
}

func (s *State) libraryGrant(row *libraryBranch, now time.Time, next *time.Time, launch bool) bool {
	for i := range row.Entitlements {
		e := &row.Entitlements[i]
		if launch && (e.Type == 4 || e.Consumed) {
			continue
		}
		if !e.covers(row, s.me.ID) || !e.EndsAt.IsZero() && !now.Before(e.EndsAt) {
			continue
		}
		if e.Type == 2 && !s.canInstallSubscription(e.SKUID) {
			continue
		}
		if e.StartsAt.After(now) {
			if next.IsZero() || e.StartsAt.Before(*next) {
				*next = e.StartsAt
			}
			continue
		}
		if !e.EndsAt.IsZero() && (next.IsZero() || e.EndsAt.Before(*next)) {
			*next = e.EndsAt
		}
		return true
	}
	return false
}

func (s *State) libraryGame(id snowflake.ID, now time.Time) (master *libraryBranch, visible bool) {
	for _, row := range s.library.apps[id] {
		registered := row.BranchID == id && row.SKU.PreorderRelease == nil && row.SKU.PreorderEstimate == nil
		if visible && !registered || *row.Flags&libraryHidden != 0 || !s.libraryGrant(row, now, &time.Time{}, true) {
			continue
		}
		if registered {
			return row, true
		}
		visible = true
	}
	return nil, visible
}

func (s *State) LibraryGames() map[snowflake.ID]bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.library.awaiting {
		return nil
	}
	now := s.now()
	games := make(map[snowflake.ID]bool, len(s.library.apps))
	for id := range s.library.apps {
		if master, visible := s.libraryGame(id, now); visible {
			games[id] = master != nil
		}
	}
	return games
}

func (s *State) RestoreLibraryBranches(account snowflake.ID, branches map[snowflake.ID]snowflake.ID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if account == s.me.ID && s.library.active == nil {
		s.library.active = branches
	}
}

func (s *State) WithLibraryLaunch(id, sku snowflake.ID, dispatch func() error) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	row, _ := s.libraryGame(id, s.now())
	if s.library.awaiting || row == nil || row.SKU.ID != sku {
		return false, errors.New("the game is no longer available in your library")
	}
	if err := dispatch(); err != nil || s.library.active[id] == row.BranchID {
		return false, err
	}
	if s.library.active == nil {
		s.library.active = make(map[snowflake.ID]snowflake.ID)
	}
	s.library.active[id] = row.BranchID
	return true, nil
}

func (s *State) PlayingStatusPrivate(id snowflake.ID, name string) (bool, time.Time) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.playingStatusPrivate(id, name)
}

func (s *State) playingStatusPrivate(id snowflake.ID, name string) (bool, time.Time) {
	var next time.Time
	if s.library.awaiting {
		return true, next
	}
	if id == 0 {
		id = s.library.apps.byName(name)
	}
	branches := s.library.apps[id]
	if len(branches) == 0 {
		return false, next
	}
	now := s.now()
	active := s.library.active[id]
	if active != 0 {
		for _, row := range branches {
			if row.BranchID == active && *row.Flags&libraryHidden == 0 && s.libraryGrant(row, now, &next, false) {
				return *row.Flags&libraryPrivate != 0, next
			}
		}
	}
	for _, row := range branches {
		if row.BranchID != active && *row.Flags&libraryHidden == 0 && s.libraryGrant(row, now, &next, false) {
			return *row.Flags&libraryPrivate != 0, next
		}
	}
	return false, next
}
