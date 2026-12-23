package session

import "time"

func (s *Session) Wake(reason string) {
	if conn := s.Conn(); conn != nil {
		conn.ExpeditedHeartbeat(5*time.Second, reason)
	}
}

func (s *Session) NetworkChanged(online bool) {
	conn := s.Conn()
	switch {
	case conn == nil:
	case online:
		conn.NetworkStateChange(5*time.Second, "network online", true)
	default:
		conn.NetworkStateChange(15*time.Second, "network offline", false)
	}
}
