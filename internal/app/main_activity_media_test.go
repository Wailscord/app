package app

import (
	"strings"
	"testing"
)

const (
	galleryImage = `{"url":"https://cdn.discordapp.com/attachments/42/7/photo.mp4?ex=3&hm=secret","alt":"Night sky"}`
	galleryVideo = `{"url":"https://media.discordapp.net/attachments/42/8/clip.webm","type":"video","width":16384,"height":1}`
	openMedia    = `[1,{"cmd":"OPEN_MEDIA_VIEWER","nonce":"one","args":{"items":[` + galleryImage + `,` + galleryVideo + `],"starting_index":1}}]`
)

func TestMainActivityMediaArguments(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	const image = `"url":"https://cdn.discordapp.com/photo.png"`
	const video = `{"type":"video",` + image
	const one = `{"items":[` + galleryImage + `]`
	for _, args := range []string{`null`, `{}`, `{"items":[]}`, `{"items":[null]}`, one + `,"starting_index":-1}`,
		one + `,"starting_index":1}`, one + `,"starting_index":0.5}`, one + `,"starting_index":"0"}`,
		one + `,"channel_id":"123"}`, one + `},"evt":"READY"`, one + `,"items":[` + galleryImage + `]}`,
		`{"items":[` + strings.Repeat(galleryImage+",", 50) + galleryImage + `]}`,
		`{"items":[` + video + `,"width":12}]}`, `{"items":[` + video + `,"height":12}]}`,
		`{"items":[{` + image + `,"type":"audio"}]}`, `{"items":[{` + image + `,"width":0}]}`,
		`{"items":[{` + image + `,"height":16385}]}`, `{"items":[{` + image + `,"alt":"a\u202eb"}]}`,
		`{"items":[{` + image + `,"alt":"` + strings.Repeat("a", 1025) + `"}]}`,
		`{"items":[{` + image + `,"proxy_url":"https://elsewhere.invalid/file"}]}`,
		`{"items":[` + galleryImage + `,{"url":"https://elsewhere.invalid/file"}]}`,
		`{"items":[{"url":"https://media.discordapp.net@elsewhere.invalid/file"}]}`,
		`{"items":[{"url":"https://cdn.discordapp.com/photo?discord_proxy_ticket=secret"}]}`,
		`{"items":[{"url":"https://cdn.discordapp.com/a/%2e%2e/photo"}]}`,
		`{"items":[{"url":"file:///tmp/file"}]}`, `{"items":[{"url":"data:image/gif;base64,AAAA"}]}`} {
		out, _ := rpc.handle(`[1,{"cmd":"OPEN_MEDIA_VIEWER","nonce":"one","args":` + args + `}]`)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("unsafe gallery reached the UI: %.120s", args)
		}
	}
	for _, location := range []mainActivityLocation{{}, {channelID: 2, guildID: 3}, {surface: voiceChannelSurface, guildID: 3}} {
		rpc.host.location = location
		out, _ := rpc.handle(openMedia)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4006 || frame.hidden {
			t.Fatal("an unassigned frame could request a gallery")
		}
	}
}

func TestMainActivityMediaBounds(t *testing.T) {
	cmd := mainActivityCommand{Command: "OPEN_MEDIA_VIEWER", Args: []byte(`{"items":[` + galleryImage + `]}`)}
	m := cmd.mediaEvent().Media
	if m == nil || m.StartingIndex != 0 || m.Items[0].Type != "image" || m.Items[0].Alt != "Night sky" || !strings.HasSuffix(m.Items[0].URL, "?ex=3&hm=secret") {
		t.Fatal("image defaults or signed URL lost")
	}
	cmd.Args = []byte(`{"items":[` + strings.Repeat(galleryImage+",", 49) + galleryVideo + `],"starting_index":49}`)
	m = cmd.mediaEvent().Media
	if m == nil || m.StartingIndex != 49 || m.Items[49].Type != "video" || *m.Items[49].Width != 16384 || *m.Items[49].Height != 1 {
		t.Fatal("a valid final video was not selectable")
	}
}
