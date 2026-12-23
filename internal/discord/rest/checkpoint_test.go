package rest

import (
	"encoding/base64"
	"encoding/json"
	"maps"
	"testing"

	"github.com/Wailscord/app/internal/bus"
)

func TestCheckpointPrivacyAndCompletion(t *testing.T) {
	f := &fakeDoer{}
	c := New(f)
	b := &bus.Bus{}
	c.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("traced a private recap") })()
	if _, err := c.Checkpoint(t.Context()); err != nil {
		t.Fatal(err)
	}
	if len(f.reqs) != 1 || f.reqs[0].method != "GET" || f.reqs[0].path != "/checkpoint" || f.reqs[0].body != "" {
		t.Fatalf("read: %+v", f.reqs)
	}
	for _, invalid := range []CheckpointCharacter{{Face: 2}, {Base: 1}, {Base: 1, Face: 1, Aura: 15}, {Base: 1, Face: 1, Outfit: 71}} {
		if c.CompleteCheckpoint(t.Context(), invalid) == nil {
			t.Fatal("accepted invalid equipment")
		}
	}
	if err := c.CompleteCheckpoint(t.Context(), CheckpointCharacter{Base: 1, Face: 2, Outfit: 70, Wearable: 1}); err != nil {
		t.Fatal(err)
	}
	if len(f.reqs) != 2 {
		t.Fatalf("unexpected completion requests: %d", len(f.reqs))
	}
	req := f.reqs[1]
	var body map[string]int
	want := map[string]int{"base": 1, "face": 2, "outfit": 70, "hat": 0, "shoes": 0, "aura": 0, "wearable": 1}
	if req.method != "POST" || req.path != "/checkpoint/complete" || json.Unmarshal([]byte(req.body), &body) != nil || !maps.Equal(body, want) {
		t.Fatalf("unexpected completion: %+v", req)
	}
}

func TestCheckpointCardFormatAndSidekick(t *testing.T) {
	f := &fakeDoer{}
	c := New(f)
	b := &bus.Bus{}
	c.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("traced private recap delivery") })()
	for format := range uint8(3) {
		if _, err := c.SendCheckpoint(t.Context(), chID, "", "123", 0, &format); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := c.SendCheckpoint(t.Context(), chID, "Hi", "123", 0, nil); err != nil {
		t.Fatal(err)
	}
	bad := uint8(3)
	if _, err := c.SendCheckpoint(t.Context(), chID, "", "123", 0, &bad); err == nil {
		t.Fatal("accepted unknown format")
	}
	if _, err := c.SendCheckpoint(t.Context(), chID, "", "123", 0, nil); err == nil {
		t.Fatal("accepted empty note")
	}
	if _, err := c.SendCheckpoint(t.Context(), chID, "hi", "", 0, nil); err == nil || len(f.reqs) != 4 {
		t.Fatal("missing nonce or extra requests")
	}
	for i, req := range f.reqs {
		var body map[string]json.RawMessage
		meta, _ := base64.StdEncoding.DecodeString(req.header.Get("X-Context-Properties"))
		if req.method != "POST" || req.path != "/channels/"+chID.String()+"/messages" || json.Unmarshal([]byte(req.body), &body) != nil ||
			body["checkpoint_data"] != nil || body["checkpoint_audience"] != nil || string(body["nonce"]) != `"123"` {
			t.Fatalf("unexpected payload: %+v", req)
		}
		format := string(body["checkpoint_card_type"])
		if i == 3 {
			if format != "" || string(meta) != `{"location":"checkpoint-sidekick"}` || string(body["content"]) != `"Hi"` {
				t.Fatalf("not a plain note: %s (%s)", req.body, meta)
			}
		} else if format != []string{"0", "1", "2"}[i] || string(meta) != `{"location":"checkpoint"}` {
			t.Fatalf("wrong card: %s (%s)", req.body, meta)
		}
	}
}
