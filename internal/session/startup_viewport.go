package session

import "sync/atomic"

type viewport struct{ w, h atomic.Int64 }

var windowViewport viewport

func (s *Session) SetViewport(w, h int) {
	windowViewport.w.Store(int64(w))
	windowViewport.h.Store(int64(h))
}
