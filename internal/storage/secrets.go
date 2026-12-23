//go:build !android && !linux

package storage

import (
	"errors"
	"os"

	"github.com/zalando/go-keyring"
)

func configDir() (string, error) { return os.UserConfigDir() }

func (s Secrets) Get(key string) (string, error) {
	v, err := keyring.Get(s.service(), key)
	if errors.Is(err, keyring.ErrNotFound) {
		return "", ErrNoSecret
	}
	return v, err
}

func (s Secrets) Set(key, value string) error { return keyring.Set(s.service(), key, value) }

func (s Secrets) Delete(key string) error {
	err := keyring.Delete(s.service(), key)
	if errors.Is(err, keyring.ErrNotFound) {
		return nil
	}
	return err
}
