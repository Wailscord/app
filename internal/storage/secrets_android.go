package storage

import "github.com/Wailscord/app/internal/androidhost"

func configDir() (string, error) {
	device, err := androidhost.ReadDevice()
	return device.Files, err
}

func (s Secrets) name(key string) string { return s.service() + "/" + key }

func (s Secrets) Get(key string) (string, error) {
	v, found, err := androidhost.SecretGet(s.name(key))
	if err == nil && !found {
		return "", ErrNoSecret
	}
	return v, err
}

func (s Secrets) Set(key, value string) error { return androidhost.SecretSet(s.name(key), value) }

func (s Secrets) Delete(key string) error { return androidhost.SecretDelete(s.name(key)) }
