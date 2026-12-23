package app

import (
	"context"
	"encoding/json"
	"errors"
	"sync"

	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/paymentprivacy"
	"github.com/Wailscord/app/internal/paymentsdk"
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
	s.watchPaymentSDKHosts()
	parent := paymentSDKOriginResult{origin: androidhost.Origin, documentOrigin: androidhost.Origin, documentGeneration: androidhost.Page()}
	return s.paymentSDK.openDocument(window, parent)
}

func paymentSDKDocumentValid(ctx context.Context, document *paymentSDKDocument) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if document.revoked.Load() || document.parent.documentGeneration != androidhost.Page() {
		document.revoke()
		return errors.New("payment SDK originating main document changed")
	}
	return nil
}

var trackingFilters = sync.OnceValues(func() ([]string, error) {
	var rules []struct {
		Trigger struct {
			URLFilter string `json:"url-filter"`
		} `json:"trigger"`
	}
	if err := json.Unmarshal([]byte(paymentprivacy.RuleList), &rules); err != nil {
		return nil, err
	}
	filters := make([]string, len(rules))
	for i, rule := range rules {
		filters[i] = rule.Trigger.URLFilter
	}
	return filters, nil
})

func preparePaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return err
	}
	if !lease.valid() {
		return errors.New("payment SDK lease is revoked")
	}
	filters, err := trackingFilters()
	if err != nil {
		return err
	}
	return androidhost.BlockURLs(filters)
}

func installPaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	if _, err := paymentsdk.IsolationRuleList(lease.parentDocumentOrigin, lease.info.URL); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := androidhost.AllowLocal(lease.info.URL, true); err != nil {
		return err
	}
	closeNative := func() <-chan struct{} {
		done := make(chan struct{})
		_ = androidhost.AllowLocal(lease.info.URL, false)
		close(done)
		return done
	}
	// myoo-ignore: go-error-string-format
	configure := func() error { return errors.New("Venmo needs its own window, which Android does not offer") }
	if !lease.attachNative(closeNative, configure) {
		return errors.New("payment SDK lease is revoked")
	}
	return nil
}
