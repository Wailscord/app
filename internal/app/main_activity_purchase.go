package app

import (
	"context"
	"crypto/rand"
	jsonv2 "encoding/json/v2"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

var (
	errActivityPurchase  = errors.New("activity purchase expired or unavailable")
	purchaseUnauthorized = mainActivityError{4009, "Activity authorization required."}
	purchaseFailed       = mainActivityError{5009, "Purchase error."}
	purchaseCanceled     = mainActivityError{5008, "Purchase was canceled by the user."}
)

type mainActivityPurchase struct {
	ctx       context.Context
	expires   time.Time
	sku       snowflake.ID
	verifying string
	opened    bool
	result    any
}

func (cmd mainActivityCommand) purchaseSKU() snowflake.ID {
	var args map[string]any
	if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args) != nil {
		return 0
	}
	if pid, present := args["pid"]; present {
		if n, ok := pid.(float64); !ok || n < 0 {
			return 0
		}
		delete(args, "pid")
	}
	value, _ := args["sku_id"].(string)
	sku, err := snowflake.Parse(value)
	if len(args) != 1 || err != nil || sku.String() != value {
		return 0
	}
	return sku
}

func (r *mainActivityRPC) requestPurchase(cmd mainActivityCommand) []activityPacket {
	if !r.authorized() {
		return []activityPacket{cmd.reply(purchaseUnauthorized)}
	}
	sku := cmd.purchaseSKU()
	if sku == 0 {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid purchase request."})}
	}
	h := r.host
	event := MainActivityEvent{Type: "purchase", RequestID: rand.Text(), ApplicationID: h.app.ID.String(), SKUID: sku.String(), TestMode: h.location.testOrigin != ""}
	ctx, cancel := r.reviewContext()
	d := h.beginDecision(ctx, event)
	if d == nil {
		cancel()
		return []activityPacket{cmd.reply(mainActivityError{4002, "The activity is not visible."})}
	}
	p := &mainActivityPurchase{ctx: ctx, expires: r.expires, sku: sku}
	h.layoutMu.Lock()
	d.purchase = p
	h.layoutMu.Unlock()
	cmd.Args = nil
	go func() {
		defer h.finishDecision()
		defer cancel()
		resolved := h.present(ctx, d, event)
		var result any = purchaseCanceled
		if !time.Now().Before(p.expires) {
			result = purchaseUnauthorized
		} else if resolved {
			result = p.result
		}
		if !h.post(cmd.reply(result)) {
			h.lease.revoke()
			return
		}
		if resolved && p.opened {
			select {
			case <-d.answer:
			case <-ctx.Done():
			}
		}
	}()
	return nil
}

func (s *AppService) CheckMainActivityPurchase(ctx context.Context, id, requestID, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	return h.purchase(ctx, requestID, "check", nil)
}

func (s *AppService) CompleteMainActivityPurchase(ctx context.Context, id, requestID, outcome string, entitlementIDs []snowflake.ID, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	switch outcome {
	case "canceled", "failed", "opened", "subscription", "purchased":
		return h.purchase(ctx, requestID, outcome, entitlementIDs)
	default:
		return errActivityPurchase
	}
}

func (h *mainActivityHost) purchase(ctx context.Context, requestID, action string, ids []snowflake.ID) error {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	d := h.pending
	if d == nil || d.id != requestID || d.answered || d.purchase == nil ||
		ctx.Err() != nil || !h.purchaseActive(d.purchase) || action != "purchased" && len(ids) != 0 {
		return errActivityPurchase
	}
	p := d.purchase
	if p.opened && (action == "opened" || action == "purchased") {
		return errActivityPurchase
	}
	dismiss := action == "canceled" || p.opened && action != "check"
	if p.verifying != "" && !(p.verifying == "check" && (dismiss || action == "failed")) {
		return errActivityPurchase
	}
	if dismiss {
		return d.decide(requestID, false)
	}
	var result any
	var err error
	switch {
	case action == "failed":
		result = purchaseFailed
	case h.location.testOrigin != "" || len(ids) != 0:
		p.verifying = action
		h.layoutMu.Unlock()
		result = h.verifyPurchase(ctx, p, ids)
		h.layoutMu.Lock()
		p.verifying = ""
		if h.pending != d || d.answered || !h.purchaseActive(p) {
			return errActivityPurchase
		}
		if ctx.Err() != nil {
			result = purchaseFailed
		}
		if _, failed := result.(mainActivityError); failed {
			err = errActivityPurchase
		}
	}
	if action == "check" && err == nil {
		return nil
	}
	if p.opened {
		d.answered = true
		d.answer <- false
		return err
	}
	if action == "purchased" && len(ids) == 0 && err == nil {
		result = []rest.ActivityEntitlement{}
	}
	p.result = result
	p.opened = action == "opened" && err == nil
	d.answered = !p.opened
	d.answer <- true
	return err
}

func (h *mainActivityHost) purchaseActive(p *mainActivityPurchase) bool {
	return p.ctx.Err() == nil && time.Now().Before(p.expires) && h.lease.valid()
}

func (h *mainActivityHost) verifyPurchase(ctx context.Context, p *mainActivityPurchase, ids []snowflake.ID) any {
	call, cancel := context.WithTimeout(p.ctx, 10*time.Second)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	testMode := h.location.testOrigin != ""
	if testMode {
		allowed, err := h.rest.ApplicationTestMode(call, h.app.ID)
		if err != nil || !allowed || call.Err() != nil || ctx.Err() != nil || !h.purchaseActive(p) {
			return purchaseUnauthorized
		}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := h.rest.ActivityReceipt(call, h.app.ID, h.account, p.sku, ids, testMode)
	if err != nil || call.Err() != nil || len(rows) == 0 {
		return purchaseFailed
	}
	return rows
}
