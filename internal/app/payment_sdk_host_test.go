package app

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/paymentsdk"
)

func testPaymentLease(owner *paymentSDKHosts, id string, guard func() bool) *paymentSDKLease {
	generation, _ := owner.epoch()
	return &paymentSDKLease{info: PaymentSDKHost{ID: id}, owner: owner, generation: generation, guard: guard}
}

func TestPaymentLeaseCannotResurrectAfterREADY(t *testing.T) {
	var connected atomic.Bool
	connected.Store(true)
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "old", connected.Load)
	if !hosts.add(lease) || !lease.valid() {
		t.Fatal("initial lease was not live")
	}
	hosts.invalidate(false)
	connected.Store(false)
	connected.Store(true)
	if lease.valid() || hosts.get("old") != nil {
		t.Fatal("old SDK lease resurrected after READY")
	}
	newLease := testPaymentLease(&hosts, "new", connected.Load)
	if !hosts.add(newLease) || !newLease.valid() {
		t.Fatal("new READY cannot authorize a new attempt")
	}
	lease.revoke()
	if hosts.get("new") != newLease || !newLease.valid() {
		t.Fatal("old teardown revoked a newer attempt")
	}
	newLease.revoke()
}

func TestPaymentLeaseFailedSessionGuardIsPermanent(t *testing.T) {
	var sameSession atomic.Bool
	sameSession.Store(true)
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "attempt", sameSession.Load)
	if !hosts.add(lease) {
		t.Fatal("lease was not registered")
	}
	sameSession.Store(false)
	if lease.valid() {
		t.Fatal("changed account/session retained SDK access")
	}
	sameSession.Store(true)
	if lease.valid() {
		t.Fatal("restoring the account/session resurrected SDK access")
	}
}

func TestPaymentLeaseRejectsLateInstallationAndOldRelease(t *testing.T) {
	var hosts paymentSDKHosts
	old := testPaymentLease(&hosts, "attempt", func() bool { return true })
	hosts.invalidate(false)
	if hosts.add(old) {
		t.Fatal("stale initialization crossed READY replacement")
	}
	fresh := testPaymentLease(&hosts, "attempt", func() bool { return true })
	if !hosts.add(fresh) {
		t.Fatal("new initialization was refused")
	}
	old.revoke()
	if hosts.get("attempt") != fresh {
		t.Fatal("old release removed a replacement handle")
	}
	fresh.revoke()
	var released atomic.Int32
	done := make(chan struct{})
	close(done)
	if fresh.attachNative(func() <-chan struct{} { released.Add(1); return done }, func() error { t.Fatal("revoked popup was configured"); return nil }) {
		t.Fatal("late native initialization survived teardown")
	}
	if released.Load() != 1 {
		t.Fatalf("late native release count = %d", released.Load())
	}
}

func TestPaymentShutdownCannotGrantMoreLeases(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "active", func() bool { return true })
	if !hosts.add(lease) {
		t.Fatal("lease was not registered")
	}
	hosts.invalidate(true)
	if lease.valid() {
		t.Fatal("shutdown retained SDK access")
	}
	_, active := hosts.epoch()
	if active || hosts.add(testPaymentLease(&hosts, "late", func() bool { return true })) {
		t.Fatal("shutdown authorized a later attempt")
	}
}

func TestPaymentTeardownDeniesResourcesBeforeNativeAcknowledgement(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "", func() bool { return true })
	host, err := paymentsdk.Start("stripe", "wails://wails.localhost", "wails://wails.localhost", lease.valid)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = host.Close() })
	if !lease.attachHost(host) || !hosts.add(lease) {
		t.Fatal("lease was not registered")
	}
	ack := make(chan struct{})
	released := make(chan struct{}, 1)
	if !lease.attachNative(func() <-chan struct{} { released <- struct{}{}; return ack }, func() error { return nil }) {
		t.Fatal("native lease did not attach")
	}
	lease.revoke()
	<-released
	if lease.valid() {
		t.Fatal("teardown retained account access while native close was pending")
	}
	close(ack)
}

func testPaymentDocument(t *testing.T, owner *paymentSDKHosts, generation uint64) *paymentSDKDocument {
	t.Helper()
	document := newPaymentSDKDocument(owner, nil, paymentSDKOriginResult{
		origin: "wails://wails.localhost", documentOrigin: "wails://wails.localhost", documentGeneration: generation,
	})
	bound, ok := owner.bindDocument(document)
	if !ok {
		t.Fatal("document registration failed")
	}
	return bound
}

func testPaymentStartupLease(owner *paymentSDKHosts, document *paymentSDKDocument) *paymentSDKLease {
	lease := testPaymentLease(owner, "", func() bool { return true })
	lease.sdk = "stripe"
	lease.document = document
	lease.parentOrigin = document.parent.origin
	lease.parentDocumentOrigin = document.parent.documentOrigin
	lease.documentGeneration = document.parent.documentGeneration
	return lease
}

func TestPaymentDocumentCapabilityCannotCrossNavigation(t *testing.T) {
	var hosts paymentSDKHosts
	old := testPaymentDocument(t, &hosts, 1)
	if same := testPaymentDocument(t, &hosts, 1); same != old {
		t.Fatal("repeated Boot replaced the live document capability")
	}
	old.revoke()
	fresh := testPaymentDocument(t, &hosts, 2)
	if old.lifetime.Err() == nil || fresh.lifetime.Err() != nil {
		t.Fatal("navigation did not cancel only the old document's requests")
	}
	if _, _, ok := hosts.authorizeDocument(nil, old.id); ok {
		t.Fatal("old document capability authorized the replacement document")
	}
	var released atomic.Int32
	old.attachNative(func() { released.Add(1) })
	old.revoke()
	if released.Load() != 1 {
		t.Fatalf("late document observer release count = %d, want 1", released.Load())
	}
	if current, _, ok := hosts.authorizeDocument(nil, fresh.id); !ok || current != fresh {
		t.Fatal("old observer teardown revoked the new document capability")
	}
	fresh.revoke()
}

func TestPaymentNavigationCancelsStartupDuringSharedCompilation(t *testing.T) {
	var hosts paymentSDKHosts
	document := testPaymentDocument(t, &hosts, 1)
	lease := testPaymentStartupLease(&hosts, document)
	var compilation paymentSDKCompilation
	begun := make(chan func(error), 1)
	var installed atomic.Bool
	startup := paymentSDKStartup{
		prepare: func(ctx context.Context, _ *paymentSDKLease) error {
			return compilation.wait(ctx, func(complete func(error)) { begun <- complete })
		},
		install: func(context.Context, *paymentSDKLease) error {
			installed.Store(true)
			return nil
		},
	}
	result := make(chan error, 1)
	go func() { _, err := startup.start(t.Context(), lease); result <- err }()
	complete := <-begun
	document.revoke()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatalf("startup after navigation = %v, want cancellation", err)
	}
	fresh := testPaymentDocument(t, &hosts, 2)
	defer fresh.revoke()
	waiting := make(chan struct{})
	next := make(chan error, 1)
	go func() {
		close(waiting)
		next <- compilation.wait(t.Context(), func(func(error)) { t.Error("shared compilation restarted") })
	}()
	<-waiting
	complete(nil)
	if err := <-next; err != nil {
		t.Fatalf("replacement document compilation = %v", err)
	}
	if installed.Load() || lease.valid() {
		t.Fatal("late compilation installed or resurrected the old document's SDK")
	}
	if current, _, ok := hosts.authorizeDocument(nil, fresh.id); !ok || current != fresh {
		t.Fatal("late compilation changed the replacement document capability")
	}
}

func TestPaymentSharedCompilationWaitersCancelIndependently(t *testing.T) {
	failed := errors.New("compilation failed")
	for _, compilationErr := range []error{nil, failed} {
		name := "success"
		if compilationErr != nil {
			name = "failure"
		}
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var compilation paymentSDKCompilation
				begun := make(chan func(error), 1)
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				first := make(chan error, 1)
				go func() {
					first <- compilation.wait(ctx, func(complete func(error)) { begun <- complete })
				}()
				complete := <-begun
				completed := false
				defer func() {
					if !completed {
						complete(context.Canceled)
					}
				}()
				second := make(chan error, 1)
				go func() {
					second <- compilation.wait(context.Background(), func(func(error)) { t.Error("shared compilation restarted") })
				}()
				synctest.Wait()
				cancel()
				if err := <-first; !errors.Is(err, context.Canceled) {
					t.Fatalf("canceled waiter = %v, want cancellation", err)
				}
				select {
				case err := <-second:
					t.Fatalf("other waiter completed before compilation: %v", err)
				default:
				}
				complete(compilationErr)
				completed = true
				if err := <-second; !errors.Is(err, compilationErr) {
					t.Fatalf("remaining waiter = %v, want %v", err, compilationErr)
				}
				if err := compilation.wait(context.Background(), func(func(error)) { t.Error("completed compilation restarted") }); !errors.Is(err, compilationErr) {
					t.Fatalf("cached compilation = %v, want %v", err, compilationErr)
				}
			})
		})
	}
}

func TestPaymentCanceledWaiterDoesNotStartCompilation(t *testing.T) {
	var compilation paymentSDKCompilation
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	err := compilation.wait(ctx, func(func(error)) { t.Fatal("canceled request started compilation") })
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled compilation = %v, want cancellation", err)
	}
}

func TestPaymentStartupDeadlineIncludesCompilation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var hosts paymentSDKHosts
		document := testPaymentDocument(t, &hosts, 1)
		defer document.revoke()
		lease := testPaymentStartupLease(&hosts, document)
		startup := paymentSDKStartup{
			prepare: func(ctx context.Context, _ *paymentSDKLease) error { <-ctx.Done(); return ctx.Err() },
			install: func(context.Context, *paymentSDKLease) error {
				t.Fatal("expired startup installed a native host")
				return nil
			},
		}
		if _, err := startup.start(context.Background(), lease); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("stalled startup = %v, want deadline", err)
		}
		if lease.valid() {
			t.Fatal("expired startup retained a lease")
		}
	})
}

func TestPaymentStoppedStartupRejectsLateNativeAttachment(t *testing.T) {
	for _, navigation := range []bool{false, true} {
		name := "cancellation"
		if navigation {
			name = "navigation"
		}
		t.Run(name, func(t *testing.T) {
			var hosts paymentSDKHosts
			document := testPaymentDocument(t, &hosts, 1)
			defer document.revoke()
			lease := testPaymentStartupLease(&hosts, document)
			started := make(chan *paymentsdk.Host, 1)
			startup := paymentSDKStartup{
				prepare: func(context.Context, *paymentSDKLease) error { return nil },
				install: func(ctx context.Context, lease *paymentSDKLease) error {
					started <- lease.host
					<-ctx.Done()
					return ctx.Err()
				},
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			result := make(chan error, 1)
			go func() { _, err := startup.start(ctx, lease); result <- err }()
			host := <-started
			t.Cleanup(func() { _ = host.Close() })
			if navigation {
				document.revoke()
			} else {
				cancel()
			}
			if err := <-result; !errors.Is(err, context.Canceled) {
				t.Fatalf("stopped native startup = %v, want cancellation", err)
			}
			currentDocument := document
			if navigation {
				currentDocument = testPaymentDocument(t, &hosts, 2)
				defer currentDocument.revoke()
			}
			var released atomic.Int32
			done := make(chan struct{})
			close(done)
			if lease.attachNative(func() <-chan struct{} { released.Add(1); return done }, func() error { return nil }) {
				t.Fatal("late native attachment revived a stopped startup")
			}
			if released.Load() != 1 {
				t.Fatalf("late native cleanup count = %d, want 1", released.Load())
			}
			response := httptest.NewRecorder()
			host.ServeHTTP(response, httptest.NewRequest(http.MethodGet, host.URL, nil))
			if response.Code != http.StatusGone {
				t.Fatalf("stopped SDK resource status = %d, want gone", response.Code)
			}
			if current, _, ok := hosts.authorizeDocument(nil, currentDocument.id); !ok || current != currentDocument {
				t.Fatal("late native cleanup revoked the current document capability")
			}
		})
	}
}
