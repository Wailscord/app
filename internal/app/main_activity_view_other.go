//go:build !android && (!darwin || ios || !cgo || server)

package app

import (
	"context"
	"errors"
)

const mainActivityViewAvailable = false

var errMainActivityViewUnavailable = errors.New("isolated activity frames are unavailable in this runtime")

type mainActivityView struct{}

func newMainActivityView(context.Context, *paymentSDKLease, string, string, func(uint64, string)) (*mainActivityView, error) {
	return nil, errMainActivityViewUnavailable
}

func (*mainActivityView) close() <-chan struct{} {
	done := make(chan struct{})
	close(done)
	return done
}

func (*mainActivityView) layout(context.Context, MainActivityBounds) error {
	return errMainActivityViewUnavailable
}

func (*mainActivityView) post(context.Context, uint64, []byte) error {
	return errMainActivityViewUnavailable
}

func (*mainActivityView) tooltip(context.Context, *activityTooltip) error {
	return errMainActivityViewUnavailable
}
