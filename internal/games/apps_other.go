//go:build !windows && (!linux || android) && (!darwin || ios || !cgo)

package games

import "errors"

const catalogOS = "darwin"

func runningApps() ([]Candidate, error) {
	return nil, errors.New("games: app discovery is not available on this system")
}

func locateApp(id string) (path string, running bool) {
	return "", false
}

func runningApp(id string) (started int64, active bool) {
	return 0, false
}
