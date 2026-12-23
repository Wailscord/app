//go:build (!linux || android || server) && (!darwin || ios || !cgo || server)

package app

func copyFileToClipboard(string) bool { return false }
