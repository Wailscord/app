//go:build darwin && !ios && cgo && !server

package app

/*
#cgo LDFLAGS: -framework AppKit

long wailscordRequestCallAttention(void);
void wailscordCancelCallAttention(long request);
*/
import "C"

func (c *Core) requestCallAttention() func() {
	request := C.wailscordRequestCallAttention()
	if request == 0 {
		return nil
	}
	return func() { C.wailscordCancelCallAttention(request) }
}
