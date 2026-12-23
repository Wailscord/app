//go:build !android && !windows && (!linux || server) && (!darwin || ios || !cgo || server)

package app

import (
	"context"
	"errors"
)

const hasNativeDocument = false

func preparePaymentSDKBridge(context.Context, *AppService) (*paymentSDKDocument, error) {
	return nil, nil
}

func paymentSDKDocumentValid(context.Context, *paymentSDKDocument) error {
	return errors.New("payment SDK native document identity is unavailable in this runtime")
}

func preparePaymentSDKHost(context.Context, *paymentSDKLease) error {
	return errors.New("payment SDK native filtering is unavailable in this runtime")
}

func installPaymentSDKHost(context.Context, *paymentSDKLease) error {
	return errors.New("payment SDK native filtering is unavailable in this runtime")
}
