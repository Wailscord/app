//go:build !android && (!darwin || ios || !cgo || server)

package app

import (
	"context"
	"errors"
)

var errVideoEmbedViewUnavailable = errors.New("isolated video playback is unavailable in this runtime")

type videoEmbedView struct{}

func newVideoEmbedView(context.Context, *paymentSDKLease, VideoEmbed, func(string)) (*videoEmbedView, error) {
	return nil, errVideoEmbedViewUnavailable
}

func (*videoEmbedView) close() <-chan struct{} {
	done := make(chan struct{})
	close(done)
	return done
}

func (*videoEmbedView) layout(context.Context, MainActivityBounds) error {
	return errVideoEmbedViewUnavailable
}

func (*videoEmbedView) pause(context.Context) error {
	return errVideoEmbedViewUnavailable
}
