//go:build !android || !cgo

package androidhost

import "errors"

func call(string, any, any) error { return errors.New("android host unavailable") }

func readNetwork(int64, []byte) int { return networkFailed }

func sendNetwork(int64, []byte, bool) bool { return false }
