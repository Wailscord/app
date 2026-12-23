package gateway

import (
	"encoding/json"
	"testing"
	"testing/synctest"
)

func TestMobileSpeaksJSON(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{
			Mobile:                true,
			Properties:            json.RawMessage(`{"os":"Android"}`),
			FastConnectProperties: json.RawMessage(`{"os":"Android","is_fast_connect":true}`),
		})
		s := h.dial(t)
		if want := "wss://gateway.discord.gg/?encoding=json&v=9&compress=zstd-stream"; s.url != want {
			t.Errorf("dial URL = %q; want %q", s.url, want)
		}
		want := `{"op":2,"d":{"token":"tok","properties":{"os":"Android","is_fast_connect":true},"capabilities":1767423,"client_state":{"guild_versions":{}},"qos_token":"CgA="}}`
		if got := string(s.nextRaw(t)); got != want {
			t.Errorf("fast-connect IDENTIFY = %s; want %s", got, want)
		}
		s.sendRaw(t, []byte(`{"t":null,"s":null,"op":10,"d":{"heartbeat_interval":41250}}`))
		s.sendRaw(t, []byte(`{"t":"MESSAGE_CREATE","s":7,"op":0,"d":{"id":"1585333964649009235","type":0}}`))
		if event := <-h.events; event.Type != "MESSAGE_CREATE" || event.Seq != 7 || string(event.Data) != `{"id":"1585333964649009235","type":0}` {
			t.Errorf("dispatch = %+v %s", event, event.Data)
		}
		s.remote <- closeFrameError{code: 4000}
		s2 := h.dial(t)
		want = `{"op":2,"d":{"token":"tok","capabilities":1767423,"properties":{"os":"Android"},"presence":{"status":"unknown","since":0,"activities":[],"afk":false},"compress":false,"client_state":{"guild_versions":{}},"qos_token":"CgA="}}`
		if got := string(s2.nextRaw(t)); got != want {
			t.Errorf("second IDENTIFY = %s; want %s", got, want)
		}
		h.stop(t)
	})
}
