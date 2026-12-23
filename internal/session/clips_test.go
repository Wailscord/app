package session

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func syntheticMovie() []byte {
	return syntheticAVC(1000, []byte{0, 0, 0, 2, 0x65, 1})
}

func syntheticAVC(duration uint32, media []byte) []byte {
	words := func(values ...uint32) []byte {
		var data []byte
		for _, n := range values {
			data = binary.BigEndian.AppendUint32(data, n)
		}
		return data
	}
	box := func(name string, parts ...[]byte) []byte {
		p := append(words(0), name...)
		for _, part := range parts {
			p = append(p, part...)
		}
		binary.BigEndian.PutUint32(p, uint32(len(p)))
		return p
	}
	ftyp := box("ftyp", []byte("isom"), words(512), []byte("isomavc1mp41"))
	video := make([]byte, 78)
	video[7], video[25], video[27] = 1, 16, 16
	config := box("avcC", []byte{1, 0x42, 0, 31, 0xff, 0xe1, 0, 2, 0x67, 1, 1, 0, 2, 0x68, 1})
	desc := box("stsd", words(0, 1), box("avc1", video, config, box("btrt", words(0, 28, 28))))
	table := box("stbl", desc, box("stts", words(0, 1, 1, duration)), box("stsc", words(0, 1, 1, 1, 1)), box("stsz", words(0, 0, 1, uint32(len(media)))), box("stco", words(0, 1, 0)))
	ref := box("dinf", box("dref", words(0, 1), box("url ", words(1))))
	info := box("minf", box("vmhd", words(1, 0, 0)), ref, table)
	timing := words(0, 0, 0, 1000, duration)
	mdia := box("mdia", box("mdhd", timing, words(0)), box("hdlr", words(0, 0), []byte("vide"), words(0, 0, 0)), info)
	track := box("trak", box("tkhd", make([]byte, 84)), mdia)
	movie := box("moov", box("mvhd", timing, make([]byte, 80)), track)
	binary.BigEndian.PutUint32(movie[bytes.Index(movie, []byte("stco"))+12:], uint32(len(ftyp)+len(movie)+8))
	return bytes.Join([][]byte{ftyp, movie, box("mdat", media)}, nil)
}

func clipInput() clips.LocalClipInput {
	return clips.LocalClipInput{Data: base64.StdEncoding.EncodeToString(syntheticMovie()), DurationMS: 1000, ApplicationID: "42", ApplicationName: "Checkers"}
}

const clipGame = `[{"session_id":"here","activities":[{"type":0,"name":"Checkers","application_id":"42"}]}]`

func clipBroadcast(t *testing.T, confirmed bool) (*broadcast, *[]int) {
	t.Helper()
	b := recordBroadcast(t, joinedViewer(t, false).Session)
	b.userID, b.conn = "1", gateway.New(gateway.Options{})
	b.runCtx, b.cancel = context.WithCancel(t.Context())
	t.Cleanup(b.cancel)
	b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"here"}`))
	var flags []int
	b.call.update = func(_ context.Context, state gateway.VoiceState) error {
		flags = append(flags, state.Flags)
		return nil
	}
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":2}`)
	b.dispatch("SESSIONS_REPLACE", clipGame)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	b.publish(t, 1, false, "connecting", 0)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:1","rtc_server_id":"90"}`)
	w := b.call.publisher.active
	w.link, w.cancel = &voiceQueue{}, func() {}
	if confirmed {
		b.dispatch("VOICE_STATE_UPDATE", ownStream)
		b.publish(t, 1, false, "connected", 100)
		if err := b.SetClipCapture(t.Context(), 1, "here", "current", 1, true); err != nil {
			t.Fatal(err)
		}
	}
	return b, &flags
}

func TestClipCaptureGateAndConsent(t *testing.T) {
	b, flags := clipBroadcast(t, false)
	signal := func(enabled bool) error { return b.SetClipCapture(t.Context(), 1, "here", "current", 1, enabled) }
	if signal(true) == nil {
		t.Fatal("enabled before the gateway confirmed our stream")
	}
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	b.publish(t, 1, false, "connected", 100)
	if _, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, clipInput()); err == nil {
		t.Fatal("saved before opt-in")
	}
	if b.SetClipCapture(t.Context(), 1, "old", "current", 1, true) == nil || b.SetClipCapture(t.Context(), 2, "here", "current", 1, true) == nil ||
		b.SetClipCapture(t.Context(), 1, "here", "previous", 1, true) == nil || b.SetClipCapture(t.Context(), 1, "here", "current", 2, true) == nil {
		t.Fatal("stale renderer enabled clipping")
	}
	if err := signal(true); err != nil || !slices.Equal(*flags, []int{1}) {
		t.Fatalf("initial flags %v, err %v", *flags, err)
	}
	patch, err := b.st.SettingsPatch(1, json.RawMessage(`{"clips":{"allowVoiceRecording":true}}`))
	if err != nil {
		t.Fatal(err)
	}
	b.dispatch("USER_SETTINGS_PROTO_UPDATE", `{"partial":true,"settings":{"type":1,"proto":"`+patch+`"}}`)
	if _, err := b.ExchangeVoice(t.Context(), "current", true, false, "off", nil, nil); err != nil {
		t.Fatal(err)
	}
	b.publish(t, 1, true, "connected", 0)
	if signal(true) == nil || signal(false) != nil {
		t.Fatal("paused publisher allowed opt-in or rejected harmless stop")
	}
	b.publish(t, 1, false, "connected", 100)
	if _, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, clipInput()); err == nil {
		t.Fatal("resume reused the previous opt-in")
	}
	if err := signal(true); err != nil {
		t.Fatal(err)
	}
	if err := b.StopSharing("current", 1); err != nil || !slices.Equal(*flags, []int{1, 3, 2, 3, 2}) {
		t.Fatalf("consent or capture bit changed unexpectedly: %v, err %v", *flags, err)
	}
	if signal(true) == nil {
		t.Fatal("stopped publisher allowed capture")
	}
}

func TestClipCaptureExcludesStage(t *testing.T) {
	s, _ := stageSession(t)
	b := recordBroadcast(t, s)
	b.userID, b.conn, b.runCtx, b.token = "1", gateway.New(gateway.Options{}), t.Context(), "current"
	b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"here"}`))
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":2}`)
	b.dispatch("GUILD_UPDATE", `{"id":"3","max_stage_video_channel_users":50}`)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`)
	b.call.link = &voiceQueue{}
	b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true}`)
	b.publish(t, 1, false, "connecting", 0)
	w := b.call.publisher.active
	w.link, w.cancel = &voiceQueue{}, func() {}
	b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true,"self_stream":true}`)
	b.publish(t, 1, false, "connected", 100)
	if err := b.SetClipCapture(t.Context(), 1, "here", "current", 1, true); !errors.Is(err, errCapture) {
		t.Fatalf("Stage opt-in = %v, want live capture rejection", err)
	}
}

func TestClipCaptureRevocation(t *testing.T) {
	for _, reason := range []string{"downgrade", "permissions", "stream", "login", "migration"} {
		t.Run(reason, func(t *testing.T) {
			b, flags := clipBroadcast(t, true)
			switch reason {
			case "downgrade":
				b.dispatch("USER_UPDATE", `{"id":"1","premium_type":1}`)
			case "permissions":
				b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`)
			case "stream":
				b.dispatch("STREAM_DELETE", `{"stream_key":"guild:3:4:1"}`)
			case "login":
				b.dispatch("AUTH_SESSION_CHANGE", `{"auth_session_id_hash":"new"}`)
			case "migration":
				b.dispatch("STREAM_SERVER_UPDATE", `{"stream_key":"guild:3:4:1","endpoint":null}`)
			}
			if !slices.Equal(*flags, []int{1, 0}) {
				t.Fatalf("expected immediate reset, flags = %v", *flags)
			}
			if _, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, clipInput()); err == nil {
				t.Fatal("revoked opt-in allowed a save")
			}
		})
	}
}

func saveTaggedClip(t *testing.T, b *broadcast) clips.LocalClip {
	t.Helper()
	clip, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, clipInput())
	if err != nil || clip.ApplicationID != "42" || clip.ApplicationName != "Checkers" || clip.DurationMS != 1000 || clip.Size != len(syntheticMovie()) || clip.CreatedAt == 0 {
		t.Fatalf("saved clip = %+v, %v", clip, err)
	}
	return clip
}

func TestLocalClipPersistenceAndIsolation(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	clip := saveTaggedClip(t, b)
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":0}`)
	b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"fresh"}`))
	if _, err := b.LocalClips(t.Context(), 1, "here"); err == nil {
		t.Fatal("a stale READY could access recordings")
	}
	list, err := b.LocalClips(t.Context(), 1, "fresh")
	if err != nil || !slices.Equal(list, []clips.LocalClip{clip}) {
		t.Fatalf("recordings after login = %+v, %v", list, err)
	}
	if got, err := b.ReadLocalClip(t.Context(), 1, "fresh", clip.ID, clip.Revision); err != nil || got != clipInput().Data {
		t.Fatal("a downgrade lost the saved recording")
	}
	if _, err := b.UploadBoardClip(t.Context(), 1, "fresh", clip.ID, clip.Revision); err == nil {
		t.Fatal("downgrade allowed slot request")
	}
	if ok, err := b.WithLocalClip(t.Context(), 1, "fresh", clip.ID, clip.Revision, func(data []byte, check func() error) (bool, error) {
		if !bytes.Equal(data, syntheticMovie()) {
			t.Fatal("wrong export contents")
		}
		b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"next"}`))
		return false, check()
	}); ok || !errors.Is(err, context.Canceled) {
		t.Fatalf("export survived login replacement: %v, %v", ok, err)
	}
	b.userID = "2"
	if list, err := b.LocalClips(t.Context(), 2, "next"); err != nil || len(list) != 0 {
		t.Fatal("other account saw the recording")
	}
	file := filepath.Join(b.opts.DataDir, "clips-1", clip.ID+".clip")
	if err := os.Link(file, filepath.Join(b.opts.DataDir, "clips-2", clip.ID+".clip")); err != nil {
		t.Fatal(err)
	}
	if _, err := b.ReadLocalClip(t.Context(), 2, "next", clip.ID, clip.Revision); err == nil {
		t.Fatal("a hardlinked file crossed accounts")
	}
	if source, err := b.ReadClipSource(t.Context(), 2, "next", clip.ID, clip.Revision); err == nil || source != (clips.ClipSource{}) {
		t.Fatal("a hardlinked original crossed accounts")
	}
	b.userID = "1"
	for _, id := range []string{"../clips-2/" + clip.ID, file, clip.ID + ".clip", "./" + clip.ID, ".integrity"} {
		if _, err := b.ReadLocalClip(t.Context(), 1, "next", id, clip.Revision); err == nil || b.DeleteLocalClip(t.Context(), 1, "next", id, clip.Revision) == nil {
			t.Fatal("accepted a path or noncanonical ID")
		}
	}
	if err := b.DeleteLocalClip(t.Context(), 1, "next", clip.ID, clip.Revision); err != nil {
		t.Fatal(err)
	}
	if list, err := b.LocalClips(t.Context(), 1, "next"); err != nil || len(list) != 0 {
		t.Fatal("deleted recording remained in gallery")
	}
}

func TestLocalClipReplacement(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	clip := saveTaggedClip(t, b)
	name := filepath.Join(b.opts.DataDir, "clips-1", clip.ID+".clip")
	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	data[len(data)-1] ^= 1
	if err := os.WriteFile(name, data, 0600); err != nil {
		t.Fatal(err)
	}
	reject := func() {
		t.Helper()
		if _, err := b.ReadLocalClip(t.Context(), 1, "here", clip.ID, clip.Revision); err == nil {
			t.Fatal("replacement returned movie bytes")
		}
		if _, err := b.UploadBoardClip(t.Context(), 1, "here", clip.ID, clip.Revision); err == nil {
			t.Fatal("replacement reached Board upload")
		}
		if source, err := b.ReadClipSource(t.Context(), 1, "here", clip.ID, clip.Revision); err == nil || source != (clips.ClipSource{}) {
			t.Fatal("replacement returned source bytes")
		}
		if _, err := b.EditLocalClip(t.Context(), 1, "here", clip.ID, clips.LocalClipEdit{Revision: clip.Revision, Title: "changed"}); err == nil {
			t.Fatal("edited a replacement")
		}
	}
	reject()
	if err := os.Rename(name, name+".old"); err != nil {
		t.Fatal(err)
	}
	data[len(data)-1] ^= 1
	if err := os.WriteFile(name+".old", data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Base(name)+".old", name); err != nil {
		t.Skipf("symlink creation unavailable: %v", err)
	}
	reject()
}

func TestLocalClipRejectsOtherMedia(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	for _, change := range [][2]string{{"vide", "soun"}, {"avc1", "mp4a"}, {"mdat", "moof"}, {"url ", "urn "}, {"avcC", "hvcC"}, {"stco", "free"}} {
		input := clipInput()
		data := bytes.ReplaceAll(syntheticMovie(), []byte(change[0]), []byte(change[1]))
		input.Data = base64.StdEncoding.EncodeToString(data)
		if _, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, input); err == nil {
			t.Errorf("accepted %s instead of %s", change[1], change[0])
		}
	}
	for _, ms := range []int{0, -1, 2000, 30001} {
		input := clipInput()
		input.DurationMS = ms
		if _, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, input); err == nil {
			t.Fatalf("accepted false duration %d", ms)
		}
	}
}

func TestLocalClipRejectsUnconfirmedGame(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	for _, sessions := range []string{
		strings.Replace(clipGame, "here", "other", 1), strings.Replace(clipGame, "Checkers", "Checkers 2", 1),
		strings.Replace(clipGame, `"type":0`, `"type":1`, 1), strings.Replace(clipGame, `"42"`, `"43"`, 1),
		strings.Replace(clipGame, `"activities":[`, `"activities":[{"type":0,"name":"Checkers","application_id":"43"},`, 1),
	} {
		b.dispatch("SESSIONS_REPLACE", sessions)
		clip, err := b.SaveLocalClip(t.Context(), 1, "here", "current", 1, clipInput())
		if err != nil || clip.ApplicationID != "" || clip.ApplicationName != "" {
			t.Fatalf("unconfirmed game tag was retained: %+v, %v", clip, err)
		}
		if _, err := b.UploadBoardClip(t.Context(), 1, "here", clip.ID, clip.Revision); err == nil {
			t.Fatal("untagged clip was eligible for upload")
		}
	}
}

type clipUpload struct {
	requestDoerFunc
	put func(context.Context, string, []byte) error
}

func (u clipUpload) PutBoardClip(ctx context.Context, url string, data []byte) error {
	return u.put(ctx, url, data)
}

const clipSlot = `{"upload_url":"https://uploads.discordapp.net/clips/42?sig=signed%2Babc","upload_filename":"clips/42/movie.mp4"}`

func TestUploadBoardClip(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	original := saveTaggedClip(t, b)
	change := clipRender(500)
	clip, err := b.EditLocalClip(t.Context(), 1, "here", original.ID, change)
	if err != nil {
		t.Fatal(err)
	}
	b.dispatch("SESSIONS_REPLACE", `[]`)
	slots, puts := 0, 0
	u := clipUpload{
		requestDoerFunc: func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			slots++
			body, err := io.ReadAll(r.Body)
			want, _ := json.Marshal(map[string]int{"file_size": clip.Size})
			if r.Method != http.MethodPost || r.Path != "/users/@me/widgets/clips/upload" || r.Header.Get("Authorization") != b.token || err != nil || !bytes.Equal(body, want) {
				t.Error("wrong upload slot request")
			}
			return &httpx.Response{Status: 200, Body: []byte(clipSlot)}, nil
		},
		put: func(_ context.Context, url string, data []byte) error {
			puts++
			if url != "https://uploads.discordapp.net/clips/42?sig=signed%2Babc" || base64.StdEncoding.EncodeToString(data) != change.Data {
				t.Error("signed URL or recording changed")
			}
			return nil
		},
	}
	b.rest = rest.New(u)
	b.rest.SetBus(b.bus)
	defer b.bus.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("upload appeared on the request bus") })()
	if _, err := b.UploadBoardClip(t.Context(), 1, "previous", clip.ID, clip.Revision); err == nil {
		t.Error("accepted expired gateway session")
	}
	if _, err := b.UploadBoardClip(t.Context(), 1, "here", "../movie.mp4", clip.Revision); err == nil {
		t.Error("accepted renderer path")
	}
	if _, err := b.UploadBoardClip(t.Context(), 1, "here", original.ID, original.Revision); err == nil {
		t.Error("accepted superseded recording")
	}
	name, err := b.UploadBoardClip(t.Context(), 1, "here", clip.ID, clip.Revision)
	if err != nil || name != "clips/42/movie.mp4" || slots != 1 || puts != 1 {
		t.Fatalf("upload result rejected or unexpected requests: slots %d PUTs %d, err %v", slots, puts, err)
	}
}

func TestUploadBoardClipCancellation(t *testing.T) {
	for _, phase := range []string{"slot", "body"} {
		for _, change := range []string{"caller", "login", "downgrade", "rotation", "READY"} {
			t.Run(phase+"/"+change, func(t *testing.T) {
				b, _ := clipBroadcast(t, true)
				clip := saveTaggedClip(t, b)
				caller, cancel := context.WithCancel(t.Context())
				defer cancel()
				retire := func(ctx context.Context) {
					switch change {
					case "caller":
						cancel()
					case "login":
						b.cancel()
					case "downgrade":
						b.dispatch("USER_UPDATE", `{"id":"1","premium_type":0}`)
					case "rotation":
						b.dispatch("AUTH_SESSION_CHANGE", `{"auth_session_id_hash":"new"}`)
					case "READY":
						b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"here"}`))
					}
					select {
					case <-ctx.Done():
					case <-time.After(time.Second):
						t.Fatal("upload did not cancel")
					}
				}
				b.rest = rest.New(clipUpload{
					requestDoerFunc: func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
						if phase == "slot" {
							retire(ctx)
						}
						return &httpx.Response{Status: 200, Body: []byte(clipSlot)}, nil
					},
					put: func(ctx context.Context, _ string, _ []byte) error {
						if phase != "body" {
							t.Fatal("stale slot started a PUT")
						}
						retire(ctx)
						return nil
					},
				})
				if name, err := b.UploadBoardClip(caller, 1, "here", clip.ID, clip.Revision); !errors.Is(err, context.Canceled) || name != "" {
					t.Fatalf("canceled upload returned a result or error %v", err)
				}
			})
		}
	}
}
