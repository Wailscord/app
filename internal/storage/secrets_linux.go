//go:build linux && !android

package storage

import (
	"errors"
	"os"

	"github.com/godbus/dbus/v5"
	"github.com/zalando/go-keyring"
)

func configDir() (string, error) { return os.UserConfigDir() }

func hasSecretService() bool {
	if mocked.Load() {
		return true
	}
	bus, err := dbus.SessionBus()
	if err != nil {
		return false
	}
	service := bus.Object("org.freedesktop.secrets", "/org/freedesktop/secrets")
	var collection dbus.ObjectPath
	if err := service.Call("org.freedesktop.Secret.Service.ReadAlias", 0, "default").Store(&collection); err != nil {
		return false
	}
	if collection != "/" {
		return true
	}
	login := bus.Object("org.freedesktop.secrets", "/org/freedesktop/secrets/collection/login")
	_, err = login.GetProperty("org.freedesktop.Secret.Collection.Label")
	return err == nil
}

func (s Secrets) name(key string) string { return s.service() + "/" + key }

func (s Secrets) Get(key string) (string, error) {
	if hasSecretService() {
		v, err := keyring.Get(s.service(), key)
		if !errors.Is(err, keyring.ErrNotFound) {
			return v, err
		}
	}
	vault, err := openSecretFile()
	if err != nil {
		return "", err
	}
	return vault.get(s.name(key))
}

func (s Secrets) Set(key, value string) error {
	service := hasSecretService()
	if service {
		if err := keyring.Set(s.service(), key, value); err != nil {
			return err
		}
	}
	vault, err := openSecretFile()
	if err != nil {
		return err
	}
	if service {
		return vault.delete(s.name(key))
	}
	return vault.set(s.name(key), value)
}

func (s Secrets) Delete(key string) error {
	if hasSecretService() {
		if err := keyring.Delete(s.service(), key); err != nil && !errors.Is(err, keyring.ErrNotFound) {
			return err
		}
	}
	vault, err := openSecretFile()
	if err != nil {
		return err
	}
	return vault.delete(s.name(key))
}
