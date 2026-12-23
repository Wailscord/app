//go:build !android

package storage

import (
	"sync/atomic"

	"github.com/zalando/go-keyring"
)

var mocked atomic.Bool

func MockKeychain(err error) (restore func()) {
	mocked.Store(true)
	if err == nil {
		keyring.MockInit()
	} else {
		keyring.MockInitWithError(err)
	}
	return func() {
		keyring.MockRestore()
		mocked.Store(false)
	}
}
