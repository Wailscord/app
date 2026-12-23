//go:build darwin && !ios && cgo && !server

package app

import (
	"errors"
	"runtime/cgo"
	"sync/atomic"
	"testing"
)

func requirePaymentHandleDeleted(t *testing.T, handle cgo.Handle) {
	t.Helper()
	defer func() {
		if recover() == nil {
			t.Error("completed native handle remains usable")
		}
	}()
	_ = handle.Value()
}

func TestPaymentNativeLateCompilationFailureReleasesHandle(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "old", func() bool { return true })
	lease.revoke()
	access := &paymentSDKNativeAccess{lease: lease, result: make(chan error, 1), closed: make(chan struct{})}
	handle := cgo.NewHandle(access)
	failed := errors.New("late native compilation failed")
	completePaymentSDKInstall(handle, failed)
	if err := <-access.result; !errors.Is(err, failed) {
		t.Fatalf("late native failure = %v, want %v", err, failed)
	}
	select {
	case <-access.closed:
	default:
		t.Fatal("failed native compilation retained its close acknowledgement")
	}
	requirePaymentHandleDeleted(t, handle)
	if lease.valid() {
		t.Fatal("late failed compilation revived its lease")
	}
}

func TestPaymentNativeLateSuccessKeepsHandleUntilAcknowledgement(t *testing.T) {
	var hosts paymentSDKHosts
	old := testPaymentLease(&hosts, "attempt", func() bool { return true })
	if !hosts.add(old) {
		t.Fatal("old lease was not registered")
	}
	var revoked atomic.Int32
	access := &paymentSDKNativeAccess{
		lease: old, result: make(chan error, 1), closed: make(chan struct{}),
		revoke: func() { revoked.Add(1) },
	}
	handle := cgo.NewHandle(access)
	access.abandoned.Store(true)
	old.revoke()
	fresh := testPaymentLease(&hosts, "attempt", func() bool { return true })
	if !hosts.add(fresh) {
		t.Fatal("replacement lease was not registered")
	}
	defer fresh.revoke()
	completePaymentSDKInstall(handle, nil)
	if err := <-access.result; err != nil {
		t.Fatalf("late native installation = %v", err)
	}
	if revoked.Load() != 1 || handle.Value() != access {
		t.Fatal("late native success was not revoked with a live callback handle")
	}
	select {
	case <-access.closed:
		t.Fatal("callback handle was released before native teardown")
	default:
	}
	releasePaymentSDKAccess(handle)
	<-access.closed
	requirePaymentHandleDeleted(t, handle)
	if hosts.get("attempt") != fresh || !fresh.valid() {
		t.Fatal("old native acknowledgement revoked the replacement lease")
	}
}
