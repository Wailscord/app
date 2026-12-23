package identity

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"time"

	"github.com/Wailscord/app/internal/storage"
)

type heartbeatSession struct {
	UUID               string `json:"uuid"`
	CreatedAtTimestamp int64  `json:"createdAtTimestamp"`
	LastUsedTimestamp  int64  `json:"lastUsedTimestamp"`
	Version            int    `json:"version"`
}

const (
	heartbeatSessionTTL   = 30 * time.Minute
	heartbeatInterval     = 15 * time.Minute
	heartbeatSaveThrottle = time.Second
)

func (s *heartbeatSession) expired(now time.Time) bool {
	return s.LastUsedTimestamp+heartbeatSessionTTL.Milliseconds()-now.UnixMilli() <= 0
}

type persisted struct {
	InstallationID   string            `json:"installation_id_v3,omitempty"`
	Fingerprint      string            `json:"fingerprint,omitempty"`
	DeviceVendorID   string            `json:"DeviceVendorID,omitempty"`
	HeartbeatSession *heartbeatSession `json:"LAST_CLIENT_HEARTBEAT_SESSION,omitempty"`
}

func loadState(path string) (persisted, error) {
	var st persisted
	if path == "" {
		return st, nil
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return st, nil
	}
	if err != nil {
		return st, fmt.Errorf("identity: read state: %w", err)
	}
	if err := json.Unmarshal(data, &st); err != nil {
		return persisted{}, fmt.Errorf("identity: decode state: %w", err)
	}
	if st.HeartbeatSession != nil && st.HeartbeatSession.Version != 1 {
		st.HeartbeatSession = nil
	}
	return st, nil
}

func saveState(path string, st persisted) error {
	if path == "" {
		return nil
	}
	data, err := json.Marshal(st)
	if err != nil {
		return fmt.Errorf("identity: encode state: %w", err)
	}
	if err := storage.WriteAtomic(path, data, 0o600); err != nil {
		return fmt.Errorf("identity: write state: %w", err)
	}
	return nil
}
