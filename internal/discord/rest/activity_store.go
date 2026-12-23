package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivitySKU struct {
	ID            snowflake.ID   `json:"id"`
	Name          *string        `json:"name"`
	Type          int            `json:"type"`
	Price         *ActivityPrice `json:"price"`
	ApplicationID snowflake.ID   `json:"application_id"`
	Flags         *uint64        `json:"flags"`
	ReleaseDate   *string        `json:"release_date"`
}

type ActivityPrice struct {
	Amount   *int64 `json:"amount"`
	Currency string `json:"currency"`
}

type ActivityEntitlement struct {
	ID              snowflake.ID   `json:"id"`
	SKUID           snowflake.ID   `json:"sku_id"`
	ApplicationID   snowflake.ID   `json:"application_id"`
	UserID          snowflake.ID   `json:"user_id"`
	GuildID         *snowflake.ID  `json:"guild_id,omitempty"`
	GiftCodeFlags   *uint64        `json:"gift_code_flags"`
	Type            int            `json:"type"`
	GifterUserID    snowflake.ID   `json:"gifter_user_id,omitempty"`
	Branches        []snowflake.ID `json:"branches,omitempty"`
	StartsAt        *string        `json:"starts_at,omitempty"`
	EndsAt          *string        `json:"ends_at,omitempty"`
	ParentID        snowflake.ID   `json:"parent_id,omitempty"`
	Consumed        *bool          `json:"consumed,omitempty"`
	Deleted         *bool          `json:"deleted,omitempty"`
	GiftCodeBatchID snowflake.ID   `json:"gift_code_batch_id,omitempty"`
}

func (e *ActivityEntitlement) Matches(app, user snowflake.ID, removal bool) bool {
	return app != 0 && user != 0 && e.ApplicationID == app && e.UserID == user && e.GuildID == nil &&
		e.ID != 0 && e.SKUID != 0 && e.Type > 0 && e.GiftCodeFlags != nil &&
		(removal || (e.Consumed == nil || !*e.Consumed) && (e.Deleted == nil || !*e.Deleted))
}

var errActivityStore = errors.New("activity store unavailable")

func (c *Client) activityStoreRead(ctx context.Context, path string, query Query, dst any) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	response, err := c.send(ctx, call{method: http.MethodGet, path: path, query: query})
	if err != nil || response.Status != http.StatusOK || ctx.Err() != nil || json.Unmarshal(response.Body, dst) != nil {
		return errActivityStore
	}
	return nil
}

func (c *Client) ActivityEntitlements(ctx context.Context, app, user snowflake.ID) ([]ActivityEntitlement, error) {
	if app == 0 || user == 0 {
		return nil, errActivityStore
	}
	client := *c
	client.bus = nil
	var rows []ActivityEntitlement
	var query Query
	query.boolean("exclude_consumed", true)
	if client.activityStoreRead(ctx, Endpoints.EntitlementsForApplication(app.String()), query, &rows) != nil || rows == nil {
		return nil, errActivityStore
	}
	rows = slices.DeleteFunc(rows, func(e ActivityEntitlement) bool { return e.GuildID != nil })
	for i := range rows {
		if !rows[i].Matches(app, user, false) {
			return nil, errActivityStore
		}
	}
	return rows, nil
}

func (c *Client) ActivityReceipt(ctx context.Context, app, user, sku snowflake.ID, ids []snowflake.ID, testMode bool) ([]ActivityEntitlement, error) {
	if app == 0 || user == 0 || sku == 0 || ctx.Err() != nil {
		return nil, errActivityStore
	}
	if len(ids) == 0 {
		return []ActivityEntitlement{}, nil
	}
	wanted := make(map[snowflake.ID]struct{}, len(ids))
	for _, id := range ids {
		if id == 0 {
			return nil, errActivityStore
		}
		wanted[id] = struct{}{}
	}
	rows, err := c.ActivityEntitlements(ctx, app, user)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	return slices.DeleteFunc(rows, func(e ActivityEntitlement) bool {
		if _, ok := wanted[e.ID]; !ok || e.SKUID != sku || (e.Type == 4) != testMode || !e.activeAt(now) {
			return true
		}
		delete(wanted, e.ID)
		return false
	}), nil
}

func (e *ActivityEntitlement) activeAt(now time.Time) bool {
	if e.StartsAt != nil {
		start, err := time.Parse(time.RFC3339Nano, *e.StartsAt)
		if err != nil || now.Before(start) {
			return false
		}
	}
	if e.EndsAt != nil {
		end, err := time.Parse(time.RFC3339Nano, *e.EndsAt)
		if err != nil || !now.Before(end) {
			return false
		}
	}
	return true
}

func (c *Client) ActivitySKUs(ctx context.Context, app snowflake.ID, testMode bool, current func() bool) ([]ActivitySKU, error) {
	if app == 0 || ctx.Err() != nil || !current() {
		return nil, errActivityStore
	}
	client := *c
	client.bus = nil
	var skus []ActivitySKU
	if testMode {
		allowed, err := client.ApplicationTestMode(ctx, app)
		if err != nil || !allowed || !current() {
			return nil, errActivityStore
		}
		if client.activityStoreRead(ctx, Endpoints.ApplicationSKUs(app.String()), nil, &skus) != nil || skus == nil {
			return nil, errActivityStore
		}
	} else {
		var listings []struct {
			SKU ActivitySKU `json:"sku"`
		}
		var query Query
		query.id("application_id", app)
		if client.activityStoreRead(ctx, Endpoints.StorePublishedListingsSKUs(), query, &listings) != nil || listings == nil {
			return nil, errActivityStore
		}
		skus = make([]ActivitySKU, 0, len(listings))
		for i := range listings {
			skus = append(skus, listings[i].SKU)
		}
	}
	return client.projectActivitySKUs(ctx, app, skus, testMode, current)
}

const activitySubscriptionGroup = 6

func (c *Client) projectActivitySKUs(ctx context.Context, app snowflake.ID, skus []ActivitySKU, testMode bool, current func() bool) ([]ActivitySKU, error) {
	hasPlans := false
	for i := range skus {
		sku := &skus[i]
		if sku.ID == 0 || sku.ApplicationID != app || sku.Type <= 0 {
			return nil, errActivityStore
		}
		if sku.Name != nil && sku.Price != nil && (testMode || sku.Type != activitySubscriptionGroup) &&
			(sku.Flags == nil || sku.Price.Amount == nil || *sku.Price.Amount < 0 || sku.Price.Currency == "") {
			return nil, errActivityStore
		}
		hasPlans = hasPlans || sku.Type == activitySubscriptionGroup
	}
	var subscriptions []ActivitySKU
	if hasPlans {
		byID := make(map[snowflake.ID]*ActivitySKU, len(skus))
		for i := range skus {
			if byID[skus[i].ID] != nil {
				return nil, errActivityStore
			}
			byID[skus[i].ID] = &skus[i]
		}
		for i := range skus {
			if skus[i].Type != activitySubscriptionGroup {
				continue
			}
			if !current() {
				return nil, errActivityStore
			}
			plans, err := c.activityPlans(ctx, app, skus[i].ID, byID)
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			if err == nil {
				subscriptions = append(subscriptions, plans...)
			}
		}
	}
	out := skus[:0]
	for _, sku := range skus {
		if sku.Name != nil && sku.Price != nil && (testMode || sku.Type != activitySubscriptionGroup) {
			out = append(out, sku)
		}
	}
	return append(out, subscriptions...), nil
}

func (c *Client) activityPlans(ctx context.Context, app, group snowflake.ID, byID map[snowflake.ID]*ActivitySKU) ([]ActivitySKU, error) {
	var listing struct {
		ApplicationID snowflake.ID `json:"application_id"`
		Subscriptions []struct {
			ApplicationID snowflake.ID `json:"application_id"`
			Flags         *uint64      `json:"sku_flags"`
			Plans         []struct {
				SKUID snowflake.ID `json:"sku_id"`
				Price *int64       `json:"price"`
			} `json:"subscription_plans"`
		} `json:"subscription_listings"`
	}
	path := Endpoints.ApplicationSubscriptionGroupListing(app.String(), group.String())
	if c.activityStoreRead(ctx, path, nil, &listing) != nil || listing.ApplicationID != 0 && listing.ApplicationID != app {
		return nil, errActivityStore
	}
	var subscriptions []ActivitySKU
	for _, sub := range listing.Subscriptions {
		if sub.ApplicationID != app || sub.Flags == nil {
			continue
		}
		for _, plan := range sub.Plans {
			sku, ok := byID[plan.SKUID]
			if !ok || sku.Name == nil || plan.Price == nil || *plan.Price < 0 {
				continue
			}
			item := *sku
			item.Flags = sub.Flags
			item.Price = &ActivityPrice{Amount: plan.Price, Currency: "usd"}
			subscriptions = append(subscriptions, item)
		}
	}
	return subscriptions, nil
}
