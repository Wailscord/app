package app

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"sync"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	inputChunk = 1 << 20
	maxInputs  = 32
)

var errAttachment = errors.New("attachment upload unavailable")

type uploadScope struct {
	account  snowflake.ID
	session  string
	channel  snowflake.ID
	document string
}

type attachmentInputs struct {
	mu      sync.Mutex
	streams map[string]*attachmentInput
}

type attachmentInput struct {
	scope   uploadScope
	current func() bool
	ctx     context.Context
	cancel  context.CancelFunc
	idle    *time.Timer
	size    int64
	chunks  chan []byte
	claimed bool

	writer sync.Mutex
	offset int64

	check     func() error
	pending   []byte
	remaining int64
}

func (a *attachmentInputs) open(lifetime context.Context, scope uploadScope, size int64, current func() bool) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(a.streams) >= maxInputs || size <= 0 || size > 1<<30 || scope.channel == 0 || lifetime.Err() != nil {
		return "", errAttachment
	}
	if a.streams == nil {
		a.streams = make(map[string]*attachmentInput)
	}
	ctx, cancel := context.WithTimeout(lifetime, time.Hour)
	p := &attachmentInput{scope: scope, current: current, ctx: ctx, cancel: cancel, idle: time.AfterFunc(time.Minute, cancel),
		size: size, remaining: size, chunks: make(chan []byte)}
	id := rand.Text()
	a.streams[id] = p
	context.AfterFunc(ctx, func() {
		p.idle.Stop()
		a.mu.Lock()
		delete(a.streams, id)
		a.mu.Unlock()
	})
	return id, nil
}

func (a *attachmentInputs) claim(id string, scope uploadScope, size int64, cancel context.CancelFunc) *attachmentInput {
	a.mu.Lock()
	defer a.mu.Unlock()
	p := a.streams[id]
	if p == nil || p.claimed || p.scope != scope || p.size != size || p.ctx.Err() != nil || !p.current() {
		return nil
	}
	p.claimed = true
	context.AfterFunc(p.ctx, cancel)
	return p
}

func (a *attachmentInputs) get(id, document string) *attachmentInput {
	a.mu.Lock()
	defer a.mu.Unlock()
	p := a.streams[id]
	if p == nil || p.scope.document != document {
		return nil
	}
	return p
}

func (p *attachmentInput) write(ctx context.Context, offset int64, encoded string) error {
	if !p.writer.TryLock() {
		return errAttachment
	}
	defer p.writer.Unlock()
	if offset != p.offset || len(encoded) > base64.StdEncoding.EncodedLen(inputChunk) || p.ctx.Err() != nil || ctx.Err() != nil || !p.current() {
		p.cancel()
		return errAttachment
	}
	chunk, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(chunk) == 0 || len(chunk) > inputChunk || offset+int64(len(chunk)) > p.size {
		p.cancel()
		return errAttachment
	}
	select {
	case <-ctx.Done():
		p.cancel()
		return ctx.Err()
	case <-p.ctx.Done():
		return errAttachment
	case p.chunks <- chunk:
		p.offset += int64(len(chunk))
		p.active()
		return nil
	}
}

func (p *attachmentInput) active() {
	if !p.idle.Reset(time.Minute) {
		p.idle.Stop()
	}
}

func (p *attachmentInput) Read(dst []byte) (int, error) {
	if p.remaining == 0 {
		return 0, io.EOF
	}
	if len(p.pending) == 0 {
		select {
		case <-p.ctx.Done():
			return 0, errAttachment
		case p.pending = <-p.chunks:
		}
		if !p.current() || p.check() != nil {
			p.cancel()
			return 0, errAttachment
		}
	}
	if err := p.ctx.Err(); err != nil {
		return 0, err
	}
	n := copy(dst, p.pending)
	p.pending = p.pending[n:]
	p.remaining -= int64(n)
	p.active()
	return n, nil
}
