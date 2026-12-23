package app

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
)

func TestStickerFileDecode(t *testing.T) {
	var input UploadStickerInput
	const digest = "900150983cd24fb0d6963f7d28e17f72"
	if err := json.Unmarshal([]byte(`{"file":{"name":"wave.png","contentType":"image/png","path":"/ignored","data":"AP8="},"originalMD5":"900150983cd24fb0d6963f7d28e17f72"}`), &input); err != nil {
		t.Fatal(err)
	}
	const limit = 524288
	file, err := input.File.decode(limit)
	if err != nil || file.Filename != "wave.png" || file.ContentType != "image/png" || !bytes.Equal(file.Data, []byte{0, 255}) || input.OriginalMD5 != digest {
		t.Fatalf("decoded sticker = %+v, original checksum=%v, err=%v", file, input.OriginalMD5, err)
	}
	data := make([]byte, limit+1)
	input.File.Data = base64.StdEncoding.EncodeToString(data[:limit])
	if file, err := input.File.decode(limit); err != nil || !bytes.Equal(file.Data, data[:limit]) {
		t.Fatalf("512 KiB sticker: %d bytes, err=%v", len(file.Data), err)
	}
	for name, encoded := range map[string]string{
		"missing":  "",
		"invalid":  "bad!",
		"data URL": "data:image/png;base64,AP8=",
		"one over": base64.StdEncoding.EncodeToString(data),
		"too long": strings.Repeat("A", base64.StdEncoding.EncodedLen(limit)+4),
	} {
		t.Run(name, func(t *testing.T) {
			input.File.Data = encoded
			if _, err := input.File.decode(limit); err == nil {
				t.Error("accepted invalid sticker data")
			}
		})
	}
}

func TestStickerUploadAccess(t *testing.T) {
	st := state.New()
	if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"guilds":[
		{"id":"10","properties":{"owner_id":"2"},"roles":[{"id":"10","permissions":"8796093022208"}]},
		{"id":"20","properties":{"owner_id":"2"},"roles":[{"id":"20","permissions":"1024"}]},
		{"id":"30","properties":{"owner_id":"1","features":["VERIFIED"]},"roles":[{"id":"30","permissions":"0"}]},
		{"id":"31","properties":{"owner_id":"1","features":["PARTNERED"]}},
		{"id":"32","properties":{"owner_id":"2"}}
	]}`)); err != nil {
		t.Fatal(err)
	}
	if limit, err := stickerUploadLimit(st, 1, 10, "image/png"); err != nil || limit != 524288 {
		t.Errorf("create expressions permission: limit=%d err=%v", limit, err)
	}
	if _, err := stickerUploadLimit(st, 1, 30, "application/json"); err != nil {
		t.Errorf("verified guild owner: %v", err)
	}
	if _, err := stickerUploadLimit(st, 1, 31, "application/json"); err != nil {
		t.Errorf("partnered guild owner: %v", err)
	}
	if _, err := stickerUploadLimit(st, 2, 10, "image/png"); !errors.Is(err, session.ErrNotLoggedIn) {
		t.Errorf("other account: got %v, want not logged in", err)
	}
	if _, err := stickerUploadLimit(st, 1, 20, "image/png"); err == nil {
		t.Error("allowed upload without create expressions permission")
	}
	if _, err := stickerUploadLimit(st, 1, 32, "image/png"); err == nil {
		t.Error("missing everyone role allowed a sticker upload")
	}
	if _, err := stickerUploadLimit(st, 1, 40, "image/png"); err == nil {
		t.Error("allowed upload to unknown guild")
	}
	if err := st.Apply("USER_UPDATE", json.RawMessage(`{"id":"1","flags":1}`)); err != nil {
		t.Fatal(err)
	}
	if limit, err := stickerUploadLimit(st, 1, 10, "image/png"); err != nil || limit != 1572864 {
		t.Errorf("staff: limit=%d err=%v", limit, err)
	}
	if _, err := stickerUploadLimit(st, 1, 10, "application/json"); err == nil {
		t.Error("allowed JSON in ordinary guild for staff")
	}
}
