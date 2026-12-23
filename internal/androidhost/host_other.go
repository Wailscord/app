//go:build !android || !cgo

package androidhost

import "errors"

func call(string, any, any) error { return errors.New("android host unavailable") }
