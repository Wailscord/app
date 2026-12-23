package voice

import (
	"net"

	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

const expedited = 46 << 2

func (l *Link) SetPriority(enabled bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.priority != enabled {
		l.priority = enabled
		markPackets(l.media, enabled)
	}
}

func (l *Link) attachMedia(conn net.Conn) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.media = conn
	if l.priority {
		markPackets(conn, true)
	}
}

func markPackets(conn net.Conn, enabled bool) {
	udp, ok := conn.(*net.UDPConn)
	if !ok {
		return
	}
	class := 0
	if enabled {
		class = expedited
	}
	if remote := udp.RemoteAddr().(*net.UDPAddr); remote.IP.To4() != nil {
		_ = ipv4.NewConn(udp).SetTOS(class)
	} else {
		_ = ipv6.NewConn(udp).SetTrafficClass(class)
	}
}
