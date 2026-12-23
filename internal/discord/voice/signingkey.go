package voice

import (
	"context"
	"crypto/ecdsa"
	"reflect"
	"sync"
	"unsafe"

	dave "github.com/thomas-vilte/dave-go/session"
	"github.com/thomas-vilte/mls-go"
	"github.com/thomas-vilte/mls-go/ciphersuite"
	"github.com/thomas-vilte/mls-go/credentials"
	"github.com/thomas-vilte/mls-go/keypackages"
)

type SignedKey struct {
	Key       []byte `json:"key"`
	Signature []byte `json:"signature"`
}

func SignKey(key *ecdsa.PrivateKey, login string) (SignedKey, error) {
	public, err := key.PublicKey.Bytes()
	if err != nil {
		return SignedKey{}, err
	}
	signature, err := ciphersuite.SignWithLabel(ciphersuite.NewSignaturePrivateKey(key), "DiscordSelfSignature", append([]byte(login+":"), public...))
	if err != nil {
		return SignedKey{}, err
	}
	return SignedKey{Key: public, Signature: signature.AsSlice()}, nil
}

func signPackage(s *dave.Session, key *ecdsa.PrivateKey, pkg []byte) error {
	client, err := mlsClient(s)
	if err != nil {
		return err
	}
	public, err := key.PublicKey.Bytes()
	if err != nil {
		return err
	}
	v := reflect.ValueOf(client).Elem()
	mu, signer, credential := v.FieldByName("mu"), v.FieldByName("sigKey"), v.FieldByName("credWithKey")
	if signer.Type() != reflect.TypeFor[*ciphersuite.SignaturePrivateKey]() || credential.Type() != reflect.TypeFor[*credentials.CredentialWithKey]() ||
		!mu.IsValid() || credential.IsNil() {
		return errRoster
	}
	lock, ok := reflect.NewAt(mu.Type(), unsafe.Pointer(mu.UnsafeAddr())).Interface().(sync.Locker)
	if !ok {
		return errRoster
	}
	lock.Lock()
	owner := *(**credentials.CredentialWithKey)(unsafe.Pointer(credential.UnsafeAddr()))
	*(**ciphersuite.SignaturePrivateKey)(unsafe.Pointer(signer.UnsafeAddr())) = ciphersuite.NewSignaturePrivateKey(key)
	*(**credentials.CredentialWithKey)(unsafe.Pointer(credential.UnsafeAddr())) = &credentials.CredentialWithKey{
		Credential: owner.Credential, SignatureKey: &key.PublicKey, PrivateKey: key, SignatureKeyBytes: public,
	}
	lock.Unlock()
	for range 100 {
		signed, err := client.FreshKeyPackageBytes(context.Background(), keypackages.InfiniteLifetime())
		if err != nil {
			return err
		}
		if len(signed) == len(pkg) {
			copy(pkg, signed)
			return nil
		}
	}
	return errRoster
}

func mlsClient(s *dave.Session) (*mls.Client, error) {
	v := reflect.ValueOf(s).Elem()
	mu, holder := v.FieldByName("mu"), v.FieldByName("mlsClient")
	if mu.Type() != reflect.TypeFor[sync.RWMutex]() || holder.Kind() != reflect.Pointer {
		return nil, errRoster
	}
	lock := (*sync.RWMutex)(mu.Addr().UnsafePointer())
	lock.RLock()
	defer lock.RUnlock()
	if holder.IsNil() {
		return nil, errRoster
	}
	client := holder.Elem().FieldByName("client")
	if client.Type() != reflect.TypeFor[*mls.Client]() {
		return nil, errRoster
	}
	return (*mls.Client)(client.UnsafePointer()), nil
}
