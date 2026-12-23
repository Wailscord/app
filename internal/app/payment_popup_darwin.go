//go:build darwin && !ios && cgo && !server

package app

/*
#include <stdbool.h>
*/
import "C"

import "github.com/Wailscord/app/internal/paymentprivacy"

//export wailscordPaymentPopupURLAllowed
func wailscordPaymentPopupURLAllowed(raw *C.char, initial C.bool) C.bool {
	return C.bool(paymentprivacy.AllowsVenmoPopupURL(C.GoString(raw), bool(initial)))
}
