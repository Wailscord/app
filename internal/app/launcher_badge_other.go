//go:build !linux || android

package app

func setLauncherBadge(int) error { return nil }
