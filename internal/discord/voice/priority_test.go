package voice

import (
	"net"
	"testing"

	"golang.org/x/net/ipv4"
)

func TestPriorityAppliesBeforeAndDuringCall(t *testing.T) {
	conn, err := net.Dial("udp4", "127.0.0.1:9")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	tos := func() int {
		value, err := ipv4.NewConn(conn).TOS()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	link := &Link{}
	link.SetPriority(true)
	link.attachMedia(conn)
	if got := tos(); got != expedited {
		t.Fatalf("TOS after connecting = %#x, want %#x", got, expedited)
	}
	link.SetPriority(false)
	if got := tos(); got != 0 {
		t.Fatalf("TOS after turning it off = %#x, want 0", got)
	}
}
