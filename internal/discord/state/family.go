package state

import (
	"context"
	"encoding/json"

	types "github.com/Wailscord/app/sdk/discord"
)

type familyAccess struct {
	revision         uint64
	pending          int
	unlocked         bool
	scheduleRevision uint64
	downtime         []downtimeInterval
}

func familyUnlocked(raw json.RawMessage) bool {
	var links []struct {
		Type   int `json:"link_type"`
		Status int `json:"link_status"`
	}
	if json.Unmarshal(raw, &links) != nil || links == nil {
		return false
	}
	for _, link := range links {
		if link.Type < 1 || link.Type > 2 || link.Status < 1 || link.Status > 5 || link.Type == 1 && link.Status == 2 {
			return false
		}
	}
	return true
}

type accountAccessRevision struct {
	age, media, mfa, email, phone, recovery uint64
}

func (s *State) accountUserUpdate(user, fallback json.RawMessage) {
	var data struct {
		Links    json.RawMessage `json:"linked_users"`
		Schedule json.RawMessage `json:"restricted_schedule"`
		Age      json.RawMessage `json:"age_verification_status"`
		Media    json.RawMessage `json:"nsfw_allowed"`
		MFA      json.RawMessage `json:"mfa_enabled"`
		Factors  json.RawMessage `json:"authenticator_types"`
		Email    json.RawMessage `json:"email"`
		Verified json.RawMessage `json:"verified"`
		Phone    json.RawMessage `json:"phone"`
	}
	if json.Unmarshal(user, &data) != nil {
		return
	}
	if data.Age != nil {
		s.accessRev.age++
	}
	if data.Media != nil {
		s.accessRev.media++
	}
	if data.MFA != nil || data.Factors != nil {
		s.accessRev.mfa++
	}
	if data.Email != nil || data.Verified != nil {
		s.accessRev.email++
	}
	if data.Phone != nil {
		s.accessRev.phone++
	}
	if data.Schedule != nil {
		s.family.scheduleRevision++
		s.family.downtime = decodeDowntime(data.Schedule)
	}
	links := data.Links
	if links == nil {
		links = fallback
	}
	if links != nil {
		s.family.revision++
		s.family.unlocked = familyUnlocked(links)
	}
}

func (s *State) BeginAccountUpdate() func(json.RawMessage) (json.RawMessage, error) {
	s.mu.RLock()
	ready, links, schedule := s.readySeq, s.family.revision, s.family.scheduleRevision
	access := s.accessRev
	pending := s.family.pending > 0
	s.mu.RUnlock()
	return func(raw json.RawMessage) (json.RawMessage, error) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.readySeq != ready {
			return nil, context.Canceled
		}
		skipLinks := pending || s.family.revision != links
		skipSchedule := s.family.scheduleRevision != schedule
		if skipLinks || skipSchedule || access != s.accessRev {
			user, err := parseObj(raw)
			if err != nil {
				return nil, err
			}
			if skipLinks {
				delete(user, "linked_users")
			}
			if skipSchedule {
				delete(user, "restricted_schedule")
			}
			if access.age != s.accessRev.age {
				delete(user, "age_verification_status")
			}
			if access.media != s.accessRev.media || access.age != s.accessRev.age {
				delete(user, "nsfw_allowed")
			}
			if access.mfa != s.accessRev.mfa {
				delete(user, "mfa_enabled")
				delete(user, "authenticator_types")
			}
			if access.email != s.accessRev.email {
				if !sameContact(user, "email", s.me.Email) {
					delete(user, "email")
				}
				delete(user, "verified")
			}
			if access.phone != s.accessRev.phone && !sameContact(user, "phone", s.me.Phone) {
				delete(user, "phone")
			}
			raw = user.raw()
		}
		if err := s.applyLocked((*State).onUserUpdate, "USER_UPDATE", raw, 0); err != nil {
			return nil, err
		}
		return raw, nil
	}
}

func sameContact(user obj, key string, current *string) bool {
	if current == nil {
		return isNull(user[key])
	}
	var value string
	return user.has(key) && json.Unmarshal(user[key], &value) == nil && value == *current
}

func (s *State) BeginFamilyLinks(write bool) func(json.RawMessage) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if write {
		s.family.pending++
	} else if s.family.pending > 0 {
		return nil
	}
	s.family.revision++
	ready, revision := s.readySeq, s.family.revision
	return func(raw json.RawMessage) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.readySeq != ready {
			return
		}
		if write {
			s.family.pending--
		}
		if s.family.revision != revision {
			return
		}
		s.family.revision++
		s.family.unlocked = familyUnlocked(raw)
	}
}

func (s *State) SettingsRestrictions() types.SettingsRestrictions {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var region struct {
		AgeGates     types.FlexInt `json:"age_gated_features"`
		TeenDefaults types.FlexInt `json:"teen_by_default_settings"`
	}
	if raw := s.extra["regional_feature_config"]; raw != nil && json.Unmarshal(raw, &region) != nil {
		return types.SettingsRestrictions{ForceRequests: true}
	}
	age := s.me.AgeVerificationStatus
	unverified := age != 3 && age != 4
	return types.SettingsRestrictions{
		FamilyUnlocked: s.me.ID != 0 && s.family.unlocked && s.family.pending == 0,
		AdsDisabled:    s.extra.boolean("ad_personalization_toggles_disabled"),
		TeenMedia:      s.me.NSFWAllowed == nil || !*s.me.NSFWAllowed,
		VerifyMedia:    unverified && region.AgeGates&2 != 0,
		VerifyRequests: unverified && region.AgeGates&4 != 0,
		ForceRequests:  s.me.ID == 0 || (age == 2 || age == 5) && region.TeenDefaults&4 != 0,
	}
}
