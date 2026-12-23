//go:build linux && !android

package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
)

var secretFileMu sync.Mutex

type secretFile struct {
	file    *File
	keyPath string
}

func openSecretFile() (secretFile, error) {
	dir, err := DataDir()
	if err != nil {
		return secretFile{}, err
	}
	return secretFile{file: NewFile(filepath.Join(dir, "secrets.json")), keyPath: filepath.Join(dir, "secrets.key")}, nil
}

func (f secretFile) cipher(create bool) (cipher.AEAD, error) {
	seed, err := os.ReadFile(f.keyPath)
	if create && errors.Is(err, fs.ErrNotExist) {
		seed = make([]byte, 32)
		_, _ = rand.Read(seed)
		err = WriteAtomic(f.keyPath, seed, 0o600)
	}
	if err != nil {
		return nil, err
	}
	machine, err := os.ReadFile("/etc/machine-id")
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	key, err := hkdf.Key(sha256.New, seed, machine, "wailscord secrets", 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}

func (f secretFile) get(name string) (string, error) {
	secretFileMu.Lock()
	defer secretFileMu.Unlock()
	var sealed map[string][]byte
	if err := f.file.Load(&sealed); err != nil {
		return "", err
	}
	data, ok := sealed[name]
	if !ok {
		return "", ErrNoSecret
	}
	aead, err := f.cipher(false)
	if err != nil {
		return "", err
	}
	value, err := aead.Open(nil, nil, data, []byte(name))
	if err != nil {
		return "", ErrNoSecret
	}
	return string(value), nil
}

func (f secretFile) set(name, value string) error {
	secretFileMu.Lock()
	defer secretFileMu.Unlock()
	aead, err := f.cipher(true)
	if err != nil {
		return err
	}
	sealed := map[string][]byte{}
	return f.file.Update(&sealed, func() error {
		sealed[name] = aead.Seal(nil, nil, []byte(value), []byte(name))
		return nil
	})
}

func (f secretFile) delete(name string) error {
	secretFileMu.Lock()
	defer secretFileMu.Unlock()
	sealed := map[string][]byte{}
	if err := f.file.Load(&sealed); err != nil {
		return err
	}
	if _, ok := sealed[name]; !ok {
		return nil
	}
	delete(sealed, name)
	return f.file.Save(sealed)
}
