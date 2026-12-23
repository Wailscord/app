//go:build windows || (linux && !android && !server)

package app

import (
	"context"
	"errors"
	"hash/fnv"
)

const hasNativeDocument = true

func preparePaymentSDKBridge(ctx context.Context, s *AppService) (*paymentSDKDocument, error) {
	if s.c.app.Load() == nil {
		return nil, nil
	}
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return nil, err
	}
	id := callingDocument(ctx)
	if id == "" {
		return nil, errors.New("payment SDK requires a call from the page")
	}
	s.watchPaymentSDKHosts()
	page := fnv.New64a()
	_, _ = page.Write([]byte(id))
	parent := paymentSDKOriginResult{origin: pageOrigin, documentOrigin: pageOrigin, documentGeneration: page.Sum64()}
	return s.paymentSDK.openDocument(window, parent)
}

func paymentSDKDocumentValid(ctx context.Context, document *paymentSDKDocument) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if document.revoked.Load() {
		return errors.New("payment SDK originating main document changed")
	}
	return nil
}

func preparePaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return err
	}
	if !lease.valid() {
		return errors.New("payment SDK lease is revoked")
	}
	return nil
}

func installPaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	closeNative := func() <-chan struct{} {
		done := make(chan struct{})
		close(done)
		return done
	}
	configure := func() error {
		return errors.New("Venmo needs its own window, which Wailscord does not open on " + systemName)
	}
	if !lease.attachNative(closeNative, configure) {
		return errors.New("payment SDK lease is revoked")
	}
	return nil
}
