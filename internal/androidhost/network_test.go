package androidhost

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
)

type fakeNetwork struct {
	network *Network
	open    func(r NetworkRequest)
	body    io.Reader

	mu      sync.Mutex
	stopped map[int64]chan struct{}
	cancels int
}

func newFakeNetwork(open func(f *fakeNetwork, r NetworkRequest)) *fakeNetwork {
	f := &fakeNetwork{stopped: map[int64]chan struct{}{}}
	f.network = NewNetwork(f)
	f.open = func(r NetworkRequest) { open(f, r) }
	return f
}

func (f *fakeNetwork) stop(id int64) chan struct{} {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.stopped[id] == nil {
		f.stopped[id] = make(chan struct{})
	}
	return f.stopped[id]
}

func (f *fakeNetwork) Open(r NetworkRequest) error {
	f.stop(r.ID)
	go f.open(r)
	return nil
}

func (f *fakeNetwork) Read(id int64, p []byte) int {
	if f.body == nil {
		<-f.stop(id)
		f.event(id, map[string]any{"error": "Canceled"})
		return networkFailed
	}
	n, err := f.body.Read(p)
	switch {
	case n > 0:
		return n
	case errors.Is(err, io.EOF):
		return networkEOF
	}
	f.event(id, map[string]any{"error": err.Error()})
	return networkFailed
}

func (f *fakeNetwork) Send(int64, []byte, bool) bool { return true }

func (f *fakeNetwork) Shut(int64, int, string) error { return nil }

func (f *fakeNetwork) Cancel(id int64) {
	close(f.stop(id))
	f.mu.Lock()
	f.cancels++
	f.mu.Unlock()
}

func (f *fakeNetwork) event(id int64, value map[string]any) {
	raw, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	f.network.Event(id, raw)
}

func (f *fakeNetwork) check(t *testing.T, cancels int) {
	t.Helper()
	synctest.Wait()
	if len(f.network.calls) != 0 || f.cancels != cancels {
		t.Errorf("%d open calls and %d cancels; want 0 and %d", len(f.network.calls), f.cancels, cancels)
	}
}

func answer(f *fakeNetwork, r NetworkRequest) {
	f.event(r.ID, map[string]any{"status": 200, "headers": [][2]string{{"content-length", "10"}, {"set-cookie", "a=1"}, {"set-cookie", "b=2"}}})
}

type closeRecorder struct {
	io.Reader
	closed int
}

func (c *closeRecorder) Close() error {
	c.closed++
	return nil
}

func TestNetworkDownload(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFakeNetwork(answer)
		source := strings.NewReader("0123456789")
		f.body = source
		resp, err := f.network.Do(t.Context(), NetworkRequest{})
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != 200 || resp.Status != "200 OK" || resp.ContentLength != 10 || len(resp.Header.Values("Set-Cookie")) != 2 {
			t.Errorf("response = %+v", resp)
		}
		p := make([]byte, 4)
		if n, err := resp.Body.Read(p); err != nil || string(p[:n]) != "0123" || source.Len() != 6 {
			t.Errorf("Read = %q, %v with %d bytes left at the host; want 6", p[:n], err, source.Len())
		}
		if rest, err := io.ReadAll(resp.Body); err != nil || string(rest) != "456789" {
			t.Errorf("rest = %q, %v", rest, err)
		}
		f.check(t, 0)
		resp.Body.Close()
		if _, err := resp.Body.Read(p); !errors.Is(err, io.EOF) {
			t.Errorf("Read after the end = %v", err)
		}
		f.check(t, 0)
	})
}

func TestNetworkStops(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		silent := func(*fakeNetwork, NetworkRequest) {}
		f := newFakeNetwork(silent)
		ctx, cancel := context.WithCancel(t.Context())
		go func() { synctest.Wait(); cancel() }()
		body := &closeRecorder{Reader: strings.NewReader("x")}
		if _, err := f.network.Do(ctx, NetworkRequest{Body: body}); !errors.Is(err, context.Canceled) {
			t.Errorf("cancel before the answer = %v", err)
		}
		f.check(t, 1)
		if body.closed != 1 {
			t.Errorf("request body closed %d times", body.closed)
		}

		f = newFakeNetwork(answer)
		ctx, cancel = context.WithCancel(t.Context())
		resp, err := f.network.Do(ctx, NetworkRequest{})
		if err != nil {
			t.Fatal(err)
		}
		go func() { synctest.Wait(); cancel() }()
		if _, err := resp.Body.Read(make([]byte, 1)); !errors.Is(err, context.Canceled) {
			t.Errorf("cancel during a read = %v", err)
		}
		f.check(t, 1)

		f = newFakeNetwork(answer)
		if resp, err = f.network.Do(t.Context(), NetworkRequest{}); err != nil {
			t.Fatal(err)
		}
		go func() { synctest.Wait(); resp.Body.Close() }()
		if _, err := resp.Body.Read(make([]byte, 1)); !errors.Is(err, net.ErrClosed) {
			t.Errorf("close during a read = %v", err)
		}
		f.check(t, 1)
	})
}

func TestNetworkErrors(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFakeNetwork(func(f *fakeNetwork, r NetworkRequest) { f.event(r.ID, map[string]any{"error": "no route"}) })
		_, err := f.network.Do(t.Context(), NetworkRequest{})
		if _, ok := errors.AsType[net.Error](err); !ok || !strings.Contains(err.Error(), "no route") {
			t.Errorf("Do = %v; want a network error", err)
		}
		f.check(t, 0)

		f = newFakeNetwork(answer)
		f.body = io.MultiReader(strings.NewReader("half"), failingReader{})
		resp, err := f.network.Do(t.Context(), NetworkRequest{})
		if err != nil {
			t.Fatal(err)
		}
		if data, err := io.ReadAll(resp.Body); string(data) != "half" || err == nil || !strings.Contains(err.Error(), "broken") {
			t.Errorf("ReadAll = %q, %v", data, err)
		}
		f.check(t, 0)
	})
}

type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, errors.New("broken") }

func TestNetworkUpload(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var got bytes.Buffer
		send := func(f *fakeNetwork, r NetworkRequest) int {
			p := make([]byte, 4)
			n := f.network.Upload(r.ID, p, true)
			for ; n >= 0; n = f.network.Upload(r.ID, p, false) {
				got.Write(p[:n])
			}
			return n
		}
		f := newFakeNetwork(func(f *fakeNetwork, r NetworkRequest) {
			f.network.Upload(r.ID, make([]byte, 4), true)
			if n := send(f, r); n != networkEOF || !r.Replay {
				t.Errorf("replayed upload ended with %d, replay %t", n, r.Replay)
			}
			answer(f, r)
		})
		source := strings.NewReader("skip0123456789")
		if _, err := source.Seek(4, io.SeekStart); err != nil {
			t.Fatal(err)
		}
		resp, err := f.network.Do(t.Context(), NetworkRequest{Body: source})
		if err != nil || got.String() != "0123456789" {
			t.Fatalf("uploaded %q, %v", got.String(), err)
		}
		resp.Body.Close()
		f.check(t, 1)

		f = newFakeNetwork(func(f *fakeNetwork, r NetworkRequest) {
			if n := send(f, r); n != networkFailed || r.Replay {
				t.Errorf("broken upload ended with %d, replay %t", n, r.Replay)
			}
			f.event(r.ID, map[string]any{"error": "the upload was interrupted"})
		})
		if _, err := f.network.Do(t.Context(), NetworkRequest{Body: failingReader{}}); err == nil || err.Error() != "broken" {
			t.Errorf("Do with a broken body = %v", err)
		}
		f.check(t, 0)
	})
}

func TestNetworkSocket(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		opened := func(f *fakeNetwork, r NetworkRequest) {
			f.event(r.ID, map[string]any{"status": http.StatusSwitchingProtocols})
			for _, text := range []string{"1", "2", "3"} {
				f.network.Message(r.ID, []byte(text), text == "2")
			}
			f.event(r.ID, map[string]any{"code": 4004, "reason": "no"})
		}
		f := newFakeNetwork(opened)
		s, status, _, err := f.network.Dial(t.Context(), "https://example.com/", nil)
		if err != nil || status != http.StatusSwitchingProtocols {
			t.Fatalf("Dial = %d, %v", status, err)
		}
		synctest.Wait()
		for _, want := range []string{"1", "2", "3"} {
			if data, binary, err := s.ReadMessage(); string(data) != want || binary != (want == "2") || err != nil {
				t.Errorf("ReadMessage = %q, %t, %v; want %q", data, binary, err, want)
			}
		}
		_, _, err = s.ReadMessage()
		if closed, ok := errors.AsType[*SocketClosed](err); !ok || closed.Code != 4004 || closed.Reason != "no" {
			t.Errorf("ReadMessage after the end = %v", err)
		}
		f.check(t, 0)

		f = newFakeNetwork(opened)
		if s, _, _, err = f.network.Dial(t.Context(), "https://example.com/", nil); err != nil {
			t.Fatal(err)
		}
		_ = s.Abort()
		if _, _, err := s.ReadMessage(); !errors.Is(err, net.ErrClosed) {
			t.Errorf("ReadMessage after Abort = %v", err)
		}
		f.check(t, 1)
	})
}
