package androidhost

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
)

const Origin = "https://wails.localhost"

var (
	handlerOnce  sync.Once
	handlerReady = make(chan struct{})
	handler      http.Handler

	exchangeMu sync.Mutex
	exchanges  = map[int64]*exchange{}
	exchangeID int64
)

func Serve(h http.Handler) {
	handlerOnce.Do(func() {
		handler = h
		close(handlerReady)
	})
}

type exchange struct {
	cancel context.CancelFunc
	body   *io.PipeReader
	out    *io.PipeWriter
	header http.Header
	status int
	sent   sync.Once
	ready  chan struct{}
	raw    []byte
}

func (e *exchange) Header() http.Header { return e.header }

func (e *exchange) WriteHeader(status int) {
	e.sent.Do(func() {
		e.status = status
		headers := make(map[string]string, len(e.header))
		for key, values := range e.header {
			headers[key] = strings.Join(values, ", ")
		}
		e.raw, _ = json.Marshal(map[string]any{"status": status, "reason": http.StatusText(status), "headers": headers})
		close(e.ready)
	})
}

func (e *exchange) Write(p []byte) (int, error) {
	if e.header.Get("Content-Type") == "" {
		e.header.Set("Content-Type", http.DetectContentType(p))
	}
	e.WriteHeader(http.StatusOK)
	return e.out.Write(p)
}

func open(raw []byte) int64 {
	var in struct {
		Method  string            `json:"method"`
		URL     string            `json:"url"`
		Headers map[string]string `json:"headers"`
	}
	if json.Unmarshal(raw, &in) != nil {
		return 0
	}
	ctx, cancel := context.WithCancel(context.Background())
	r, err := http.NewRequestWithContext(ctx, in.Method, in.URL, http.NoBody)
	if err != nil || r.URL.Scheme+"://"+r.URL.Host != Origin || r.URL.User != nil {
		cancel()
		return 0
	}
	for key, value := range in.Headers {
		if !strings.HasPrefix(http.CanonicalHeaderKey(key), "If-") {
			r.Header.Set(key, value)
		}
	}
	r.RequestURI = r.URL.RequestURI()
	body, out := io.Pipe()
	e := &exchange{cancel: cancel, body: body, out: out, header: http.Header{}, ready: make(chan struct{})}
	exchangeMu.Lock()
	exchangeID++
	id := exchangeID
	exchanges[id] = e
	exchangeMu.Unlock()
	go e.serve(r)
	return id
}

func (e *exchange) serve(r *http.Request) {
	defer func() {
		if v := recover(); v != nil && v != http.ErrAbortHandler {
			panic(v)
		}
		e.WriteHeader(http.StatusOK)
		e.out.Close()
	}()
	select {
	case <-handlerReady:
		handler.ServeHTTP(e, r)
	case <-r.Context().Done():
	}
}

func lookup(id int64) *exchange {
	exchangeMu.Lock()
	defer exchangeMu.Unlock()
	return exchanges[id]
}

func head(id int64) []byte {
	e := lookup(id)
	if e == nil {
		return nil
	}
	<-e.ready
	return e.raw
}

func read(id int64, p []byte) int {
	e := lookup(id)
	if e == nil {
		return -1
	}
	n, err := e.body.Read(p)
	if n == 0 && err != nil {
		return -1
	}
	return n
}

func closeExchange(id int64) {
	exchangeMu.Lock()
	e := exchanges[id]
	delete(exchanges, id)
	exchangeMu.Unlock()
	if e != nil {
		e.cancel()
		e.body.CloseWithError(context.Canceled)
	}
}
