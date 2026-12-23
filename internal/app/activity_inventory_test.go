package app

import (
	"errors"
	"testing"
)

func TestDMAffinityRequiresMainDocument(t *testing.T) {
	service := &AppService{c: &Core{}}
	positive, err := service.HasDMAffinity(t.Context(), 10, "session", "stale-document", 12)
	if !errors.Is(err, errNoApp) || positive {
		t.Fatalf("affinity outside the main document = %t, %v", positive, err)
	}
}

func TestFriendsWidgetRequiresMainDocument(t *testing.T) {
	service := &AppService{c: &Core{}}
	if rows, err := service.FriendsWidgetOrder(t.Context(), 10, "session", "stale-document"); !errors.Is(err, errNoApp) || rows != nil {
		t.Fatal("friends projection was available outside the main document")
	}
}

func TestActivityInventoryRequiresMainDocument(t *testing.T) {
	service := &AppService{c: &Core{}}
	entries, err := service.ActivityInventory(t.Context(), 10, "session", "stale-document")
	if !errors.Is(err, errNoApp) || entries != nil {
		t.Fatalf("inventory without a main application = %v, %v; want no entries and errNoApp", entries, err)
	}
}

func TestMemberActivityRequiresMainDocument(t *testing.T) {
	service := &AppService{c: &Core{}}
	entries, err := service.MemberActivity(t.Context(), 10, "session", "stale-document")
	if !errors.Is(err, errNoApp) || entries != nil {
		t.Fatal("member activity was available outside the main document")
	}
	if err := service.SetMemberActivityHidden(t.Context(), 10, "session", "stale-document", true); !errors.Is(err, errNoApp) {
		t.Fatalf("set member activity visibility outside main document = %v, want errNoApp", err)
	}
}
