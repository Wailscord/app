package session

import (
	"encoding/json"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/voice"
)

func TestStreamDrawingPermission(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	join := func() {
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
	}
	join()
	s.call.link = &voiceQueue{}
	exchange := func(enable, available bool) {
		t.Helper()
		out, err := s.ExchangeVoice(t.Context(), "current", false, false, "off", nil, &voice.VideoInput{AllowDrawing: enable})
		if err != nil || out.DrawingAvailable != available {
			t.Fatalf("drawing availability = %v, %v", out.DrawingAvailable, err)
		}
	}
	s.call.drawingEndpoint = true
	exchange(true, false)
	if len(*sent) != 0 {
		t.Fatal("unassigned voice enabled annotations")
	}
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"apex_experiments":{"assignments":{"1":{"1":{"assignments":[[1780205065,1]]}}}},"guilds":[{"id":"3","properties":{"id":"3","owner_id":"2"},"roles":[{"id":"3","permissions":"3146752"}],"channels":[{"id":"4","type":2}]}]}`)); err != nil {
		t.Fatal(err)
	}
	s.call.drawingEndpoint = false
	join()
	exchange(true, false)
	s.call.drawingEndpoint = true
	exchange(true, true)
	exchange(true, true)
	exchange(false, true)
	if len(*sent) != 2 || (*sent)[0].Flags != 16 || (*sent)[1].Flags != 0 {
		t.Fatalf("permission updates = %+v", *sent)
	}
	exchange(true, true)
	s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{"auth_session_id_hash":"replacement"}`)})
	exchange(true, false)
	if len(*sent) != 4 || (*sent)[3].Flags != 0 {
		t.Fatalf("drawing survived login rotation: %+v", *sent)
	}
}
