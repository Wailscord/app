package androidhost

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"testing"
)

func request(t *testing.T, method, url string, headers map[string]string) int64 {
	t.Helper()
	raw, err := json.Marshal(map[string]any{"method": method, "url": url, "headers": headers})
	if err != nil {
		t.Fatal(err)
	}
	return open(raw)
}

func body(id int64) string {
	var out []byte
	buffer := make([]byte, 4)
	for n := read(id, buffer); n >= 0; n = read(id, buffer) {
		out = append(out, buffer[:n]...)
	}
	return string(out)
}

func TestExchange(t *testing.T) {
	Serve(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/range":
			w.Header().Set("Content-Range", "bytes 2-5/10")
			w.WriteHeader(http.StatusPartialContent)
			fmt.Fprint(w, r.Header.Get("Range"), "|", r.Header.Get("If-None-Match"))
		case "/broken":
			fmt.Fprint(w, "half")
			panic(http.ErrAbortHandler)
		case "/endless":
			for {
				if _, err := io.WriteString(w, "data"); err != nil {
					return
				}
			}
		}
	}))

	id := request(t, http.MethodGet, Origin+"/range", map[string]string{"Range": "bytes=2-5", "If-None-Match": "old"})
	var got struct {
		Status  int               `json:"status"`
		Headers map[string]string `json:"headers"`
	}
	if err := json.Unmarshal(head(id), &got); err != nil || got.Status != http.StatusPartialContent || got.Headers["Content-Range"] != "bytes 2-5/10" {
		t.Errorf("head = %+v, %v", got, err)
	}
	if text := body(id); text != "bytes=2-5|" {
		t.Errorf("body = %q; the range must arrive and the cache condition must not", text)
	}
	closeExchange(id)
	if head(id) != nil || read(id, make([]byte, 1)) != -1 {
		t.Error("a closed exchange still answers")
	}

	id = request(t, http.MethodGet, Origin+"/broken", nil)
	if text := body(id); text != "half" {
		t.Errorf("aborted body = %q", text)
	}
	closeExchange(id)

	id = request(t, http.MethodGet, Origin+"/endless", nil)
	head(id)
	closeExchange(id)

	for _, url := range []string{"https://example.com/", "http://wails.localhost/", "https://user@wails.localhost/", "https://wails.localhost:8443/", "::"} {
		if id := request(t, http.MethodGet, url, nil); id != 0 {
			t.Errorf("opened %s", url)
		}
	}
}

func TestEventsKeepTheOrderOfPackets(t *testing.T) {
	var got []string
	g := &Guest{id: 7, receive: func(message string) { got = append(got, message) }}
	guestMu.Lock()
	guests[g.id] = g
	guestMu.Unlock()
	for i := range 3 {
		receive([]byte(fmt.Sprintf(`{"type":"guest","guest":7,"message":"%d"}`, i)))
	}
	receive([]byte(`{"type":"guest","guest":8,"message":"other"}`))
	if fmt.Sprint(got) != "[0 1 2]" {
		t.Errorf("messages = %v", got)
	}
	before := Page()
	receive([]byte(`{"type":"page"}`))
	if Page() != before+1 {
		t.Error("a new document was not counted")
	}
}

func TestForegroundChangesKeepTheirOrder(t *testing.T) {
	var got []bool
	Listen(Events{Active: func(active bool) { got = append(got, active) }})
	t.Cleanup(func() { events = nil })
	for i := range 6 {
		receive([]byte(fmt.Sprintf(`{"type":"active","active":%t}`, i%2 == 0)))
	}
	if fmt.Sprint(got) != "[true false true false true false]" {
		t.Errorf("foreground changes = %v", got)
	}
}
