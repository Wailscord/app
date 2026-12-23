package rest

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestProductFileSlot(t *testing.T) {
	reply := `{"attachments":[{"id":"1","upload_filename":"key/a.png","upload_url":"https://uploads.discordapp.net/product"}]}`
	c := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		var body struct {
			Files []UploadFile `json:"files"`
		}
		if req.Method != "POST" || req.Path != "/guilds/42/products/attachments" || json.NewDecoder(req.Body).Decode(&body) != nil ||
			len(body.Files) != 1 || body.Files[0].ID == "" || body.Files[0].Filename != "a.png" || body.Files[0].FileSize != 1<<30 {
			t.Fatal("wrong product slot request")
		}
		return &httpx.Response{Status: 200, Body: []byte(reply)}, nil
	}))
	file := UploadFile{Filename: "a.png", FileSize: 1 << 30}
	if slot, err := c.ProductUpload(t.Context(), 42, file); err != nil || slot.UploadFilename != "key/a.png" {
		t.Fatal("valid product slot not returned")
	}
	for _, reply = range []string{`{}`, `{"attachments":[{},{}]}`, `{"attachments":[{"upload_filename":"../a.png"}]}`} {
		if _, err := c.ProductUpload(t.Context(), 42, file); err == nil {
			t.Fatal("accepted ambiguous or unsafe product slot")
		}
	}
}
