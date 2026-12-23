package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type activityUploadTransport struct {
	do  func(context.Context, *httpx.Request) (*httpx.Response, error)
	put func(context.Context, string, []byte) error
}

func (transport activityUploadTransport) Do(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
	return transport.do(ctx, req)
}
func (transport activityUploadTransport) PutActivityMoment(ctx context.Context, url string, body []byte) error {
	return transport.put(ctx, url, body)
}

func activityUploadSession(t *testing.T) (*Session, string, context.CancelFunc) {
	t.Helper()
	s, _ := activityTestSession(t)
	login, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	s.runCtx = login
	raw := json.RawMessage(activityReadyFixture)
	s.beginEmbeddedActivityReady(raw)
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "READY", Data: raw})
	lease, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	return s, lease, cancel
}

func authorizeMoment(t *testing.T, s *Session, lease string) {
	t.Helper()
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Header.Get("Authorization") != "Bearer board" {
			t.Fatal("wrong delegated credential")
		}
		return &httpx.Response{Status: 200, Body: []byte(whiteboardAuth)}, nil
	}))
	if _, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, lease, "board", false); err != nil {
		t.Fatal(err)
	}
}

func previewBoardImage(_ context.Context, name string) (rest.MultipartFile, string, error) {
	return rest.MultipartFile{Filename: "image.gif", ContentType: "image/gif", Data: []byte("GIF89a")}, "Shared from **" + name + "**", nil
}

func sendBoardImage(ctx context.Context, s *Session, lease string) error {
	return s.SendEmbeddedActivityMoment(ctx, 10, lease, "review", 201, state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}})
}

func TestActivityUploadsCancelWithGuestReadyAndLogin(t *testing.T) {
	for _, flow := range []string{"image", "preview", "moment slot", "moment body", "moment post"} {
		for _, lifetime := range []string{"caller", "frame", "membership", "READY", "login", "OAuth", "dismiss"} {
			if flow == "image" && lifetime == "dismiss" {
				continue
			}
			t.Run(flow+"/"+lifetime, func(t *testing.T) {
				s, lease, cancelLogin := activityUploadSession(t)
				authorizeMoment(t, s, lease)
				if flow != "image" && flow != "preview" {
					if _, err := s.PreviewEmbeddedActivityMoment(t.Context(), 10, lease, "review", previewBoardImage); err != nil {
						t.Fatal(err)
					}
				}
				caller, cancelCaller := context.WithCancel(t.Context())
				defer cancelCaller()
				started := make(chan context.Context, 1)
				block := func(ctx context.Context) error { started <- ctx; <-ctx.Done(); return ctx.Err() }
				s.rest = rest.New(activityUploadTransport{
					do: func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
						if req.Method == http.MethodGet {
							if req.Path == "/channels/101" {
								return &httpx.Response{Status: 200, Body: []byte(`{"id":"101","guild_id":"100","type":20,"name":"Whiteboard"}`)}, nil
							}
						}
						if req.Method != http.MethodPost {
							return nil, errors.New("unexpected upload request")
						}
						if (flow == "moment body" || flow == "moment post") && req.Path == "/channels/201/attachments" {
							return &httpx.Response{Status: 200, Body: []byte(`{"attachments":[{"id":"1","upload_url":"https://uploads.discordapp.net/activity-test","upload_filename":"activity-test/image.gif"}]}`)}, nil
						}
						return nil, block(ctx)
					},
					put: func(ctx context.Context, _ string, _ []byte) error {
						if flow == "moment post" {
							return nil
						}
						if flow != "moment body" {
							t.Error("canceled slot unexpectedly uploaded a body")
						}
						return block(ctx)
					},
				})
				finished := make(chan error, 1)
				go func() {
					image := rest.MultipartFile{Filename: "image.gif", ContentType: "image/gif", Data: []byte("GIF89a")}
					var err error
					switch flow {
					case "image":
						_, err = s.UploadEmbeddedActivityImage(caller, 10, lease, 101, image)
					case "preview":
						_, err = s.PreviewEmbeddedActivityMoment(caller, 10, lease, "review", func(ctx context.Context, _ string) (rest.MultipartFile, string, error) {
							return rest.MultipartFile{}, "", block(ctx)
						})
					default:
						err = sendBoardImage(caller, s, lease)
					}
					finished <- err
				}()
				var requestContext context.Context
				select {
				case requestContext = <-started:
				case err := <-finished:
					t.Fatalf("upload ended before HTTP stage: %v", err)
				}
				switch lifetime {
				case "caller":
					cancelCaller()
				case "frame":
					if err := s.CloseEmbeddedActivity(10, lease); err != nil {
						t.Fatal(err)
					}
				case "membership":
					s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "EMBEDDED_ACTIVITY_UPDATE_V2", Data: json.RawMessage(`{"application_id":"1070087967294631976","launch_id":null,"composite_instance_id":null,"location":{"id":"101","kind":"gc","channel_id":"101","guild_id":"100"},"participants":[]}`)})
				case "READY":
					s.beginEmbeddedActivityReady(json.RawMessage(activityReadyFixture))
				case "login":
					cancelLogin()
				case "OAuth":
					s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"board"}`)})
				case "dismiss":
					s.CloseEmbeddedActivityMoment(10, lease, "review")
				}
				select {
				case err := <-finished:
					if !errors.Is(err, context.Canceled) || requestContext.Err() == nil {
						t.Fatalf("upload did not cancel its native HTTP stage: %v", err)
					}
				case <-time.After(time.Second):
					t.Fatal("upload survived its guest, READY or login lifetime")
				}
			})
		}
	}
}

func TestActivityMomentPinnedDelivery(t *testing.T) {
	for _, reason := range []string{"sent", "changed", "expired"} {
		t.Run(reason, func(t *testing.T) {
			s, lease, _ := activityUploadSession(t)
			authorizeMoment(t, s, lease)
			image, err := s.PreviewEmbeddedActivityMoment(t.Context(), 10, lease, "review", previewBoardImage)
			if err != nil {
				t.Fatal(err)
			}
			defer s.CloseEmbeddedActivityMoment(10, lease, "review")
			slots, uploads, posts := 0, 0, 0
			s.rest = rest.New(activityUploadTransport{
				do: func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					if req.Method != "POST" {
						t.Fatal("unexpected request")
					}
					if req.Path == "/channels/201/attachments" {
						slots++
						return &httpx.Response{Status: 200, Body: []byte(`{"attachments":[{"id":"1","upload_url":"https://uploads.discordapp.net/key","upload_filename":"key/image.gif"}]}`)}, nil
					}
					posts++
					var body struct {
						Content, Nonce string
						Attachments    []rest.Attachment
					}
					if req.Path != "/channels/201/messages" || json.NewDecoder(req.Body).Decode(&body) != nil || body.Content != "Shared from **Whiteboard**" ||
						body.Nonce == "" || len(body.Attachments) != 1 || body.Attachments[0].UploadedFilename != "key/image.gif" {
						t.Fatal("wrong Whiteboard caption or media")
					}
					return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"1","author":{"id":"10"},"channel_id":"201","nonce":%q,"attachments":[{"id":"9","filename":"image.gif"}]}`, body.Nonce)}, nil
				},
				put: func(_ context.Context, raw string, data []byte) error {
					uploads++
					if string(data) != string(image.Data) || raw != "https://uploads.discordapp.net/key" {
						t.Fatal("upload differed from preview")
					}
					if reason == "changed" {
						return s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"201","type":1,"recipients":[{"id":"12"}]}`))
					}
					return nil
				},
			})
			if reason == "expired" {
				s.CloseEmbeddedActivityMoment(10, lease, "review")
			}
			if err := sendBoardImage(t.Context(), s, lease); (err == nil) != (reason == "sent") {
				t.Fatalf("unexpected delivery: %v", err)
			}
			if sendBoardImage(t.Context(), s, lease) == nil {
				t.Fatal("sent twice")
			}
			if posts > 1 || (posts == 1) != (reason == "sent") || uploads != slots || slots > 1 || (slots == 0) != (reason == "expired") {
				t.Fatalf("slots=%d uploads=%d posts=%d", slots, uploads, posts)
			}
		})
	}
}

func TestActivityMomentReview(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, lease, _ := activityUploadSession(t)
		loads := 0
		preview := func(id string) error {
			_, err := s.PreviewEmbeddedActivityMoment(t.Context(), 10, lease, id, func(ctx context.Context, name string) (rest.MultipartFile, string, error) {
				loads++
				return previewBoardImage(ctx, name)
			})
			return err
		}
		if preview("anonymous") == nil || loads != 0 {
			t.Fatal("unverified guest fetched media")
		}
		authorizeMoment(t, s, lease)
		if preview("first") != nil || preview("review") == nil || sendBoardImage(t.Context(), s, lease) == nil || loads != 1 {
			t.Fatal("overlapping or stale moment accepted")
		}
		s.CloseEmbeddedActivityMoment(10, lease, "first")
		if err := preview("review"); err != nil {
			t.Fatal(err)
		}
		s.CloseEmbeddedActivityMoment(10, lease, "first")
		attempts := 0
		s.rest = rest.New(activityUploadTransport{
			do: func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				if req.Method != http.MethodPost || req.Path != "/channels/201/attachments" {
					t.Fatal("unexpected destination")
				}
				attempts++
				return nil, errors.New("temporary failure with private data")
			},
			put: func(context.Context, string, []byte) error {
				t.Fatal("uploaded without a slot")
				return context.Canceled
			},
		})
		for range 2 {
			if err := sendBoardImage(t.Context(), s, lease); err == nil || strings.Contains(err.Error(), "private") {
				t.Fatal("unconfirmed delivery or private error exposed")
			}
		}
		if attempts != 1 || loads != 2 {
			t.Fatalf("want two previews and one upload attempt, got %d previews and %d attempts", loads, attempts)
		}
		time.Sleep(5 * time.Minute)
		synctest.Wait()
		if s.embeddedActivities.leases[lease].moment != nil || sendBoardImage(t.Context(), s, lease) == nil {
			t.Fatal("preview retained past the review deadline")
		}
	})
}
