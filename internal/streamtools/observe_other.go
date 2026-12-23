//go:build (!linux || android) && (!darwin || ios || !cgo)

package streamtools

func Observe(notify func(count int)) func() { return nil }
