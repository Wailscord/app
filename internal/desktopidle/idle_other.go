//go:build !windows && (!linux || android) && (!darwin || ios || !cgo)

package desktopidle

import "time"

func SinceInput() time.Duration { return -1 }

func Observe(notify func(locked, suspended bool)) func() { return func() {} }
