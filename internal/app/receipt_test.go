package app

import "testing"

func TestReceiptPDF(t *testing.T) {
	if got, err := receiptPDF([]byte("JVBERi0x\r\nLjc=\n")); err != nil || string(got) != "%PDF-1.7" {
		t.Fatalf("got %q, %v", got, err)
	}
	for _, raw := range []string{"", "not base64", "PGh0bWw+"} {
		if _, err := receiptPDF([]byte(raw)); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
}
