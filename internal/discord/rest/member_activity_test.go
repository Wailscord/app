package rest

import (
	"encoding/base64"
	"encoding/json"
	"testing"

	"github.com/Wailscord/app/internal/bus"
)

func TestMemberActivityReply(t *testing.T) {
	f := &fakeDoer{}
	c := New(f)
	b := &bus.Bus{}
	c.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private member activity trace") })()
	card := json.RawMessage(`{"unverified_content":{"author_id":"11","content_type":1}}`)
	_, err := c.SendActivityReply(t.Context(), chID, SendMessageParams{Content: "hello", Nonce: "23", Location: LocationMemberList}, card)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.reqs) != 1 {
		t.Fatalf("sent %d requests", len(f.reqs))
	}
	req := f.reqs[0]
	var body map[string]json.RawMessage
	meta, _ := base64.StdEncoding.DecodeString(req.header.Get("X-Context-Properties"))
	if req.method != "POST" || req.path != "/channels/"+chID.String()+"/messages" || string(meta) != `{"location":"content_inventory_memberlist"}` ||
		json.Unmarshal([]byte(req.body), &body) != nil || string(body["content_inventory_entry"]) != string(card) || string(body["content"]) != `"hello"` || string(body["nonce"]) != `"23"` {
		t.Fatalf("bad activity payload: %s (%s)", req.body, meta)
	}
}
