package voice

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"reflect"
	"sync"

	"github.com/thomas-vilte/dave-go/mediakeys"
	dave "github.com/thomas-vilte/dave-go/session"
	"github.com/thomas-vilte/mls-go"
	"golang.org/x/crypto/scrypt"

	"github.com/Wailscord/app/sdk/snowflake"
)

type Roster map[snowflake.ID][]byte

func (l *Link) Roster() Roster {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase != "connected" {
		return nil
	}
	return l.roster
}

func (l *Link) EpochCode() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase != "connected" {
		return ""
	}
	return l.privacyCode
}

func readRoster(ctx context.Context, s *dave.Session) (Roster, error) {
	v := reflect.ValueOf(s).Elem()
	mu, holder, epoch := v.FieldByName("mu"), v.FieldByName("mlsClient"), v.FieldByName("activeEpoch")
	if mu.Type() != reflect.TypeFor[sync.RWMutex]() || holder.Kind() != reflect.Pointer || epoch.Kind() != reflect.Pointer {
		return nil, errRoster
	}
	lock := (*sync.RWMutex)(mu.Addr().UnsafePointer())
	lock.RLock()
	defer lock.RUnlock()
	if holder.IsNil() || epoch.IsNil() {
		return nil, errRoster
	}
	client, group := holder.Elem().FieldByName("client"), epoch.Elem().FieldByName("groupID")
	if client.Type() != reflect.TypeFor[*mls.Client]() || group.Type() != reflect.TypeFor[[]byte]() {
		return nil, errRoster
	}
	members, err := (*mls.Client)(client.UnsafePointer()).ListMembers(ctx, bytes.Clone(group.Bytes()))
	if err != nil {
		return nil, err
	}
	out := make(Roster, len(members))
	for _, m := range members {
		if len(m.Identity) != 8 || len(m.SigningKey) == 0 {
			return nil, errRoster
		}
		out[snowflake.ID(binary.BigEndian.Uint64(m.Identity))] = bytes.Clone(m.SigningKey)
	}
	return out, nil
}

var errRoster = errors.New("voice identities unavailable")

var fingerprintSalt = []byte{0x24, 0xca, 0xb1, 0x7a, 0x7a, 0xf8, 0xec, 0x2b, 0x82, 0xb4, 0x12, 0xb9, 0x2d, 0xab, 0x19, 0x2e}

func PairCode(a snowflake.ID, keyA []byte, b snowflake.ID, keyB []byte) (string, error) {
	if len(keyA) == 0 || len(keyB) == 0 {
		return "", errRoster
	}
	identity := func(id snowflake.ID, key []byte) []byte {
		out := append([]byte{0, 0}, key...)
		return binary.BigEndian.AppendUint64(out, uint64(id))
	}
	first, second := identity(a, keyA), identity(b, keyB)
	if bytes.Compare(first, second) > 0 {
		first, second = second, first
	}
	sum, err := scrypt.Key(append(first, second...), fingerprintSalt, 16384, 8, 2, 64)
	if err != nil {
		return "", err
	}
	return mediakeys.DisplayableCode(sum, 45, 5)
}
