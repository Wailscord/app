//go:build !darwin || ios

package app

func openedAtLogin() bool { return false }
