package games

func Find(bundleID string) (installed, running bool) {
	path, running := locateApp(bundleID)
	return path != "", running
}
