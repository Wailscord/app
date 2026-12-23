package app

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

type pendingSearch struct{ retry string }

func (s pendingSearch) Do(context.Context, *httpx.Request) (*httpx.Response, error) {
	return &httpx.Response{
		Status: http.StatusAccepted,
		Header: http.Header{"Retry-After": {s.retry}},
		Body:   []byte(`{}`),
	}, nil
}

func TestPendingSearchResponse(t *testing.T) {
	for _, tc := range []struct {
		method, path, retry string
		seconds             int
	}{
		{http.MethodGet, rest.Endpoints.SearchGuild("111"), "3", 3},
		{http.MethodGet, rest.Endpoints.SearchChannel("222"), "0", 5},
		{http.MethodPost, rest.Endpoints.SearchTabsDMs(), "", 5},
		{http.MethodPost, rest.Endpoints.SearchTabsGuild("111"), "7", 7},
	} {
		t.Run(tc.path, func(t *testing.T) {
			client := rest.New(pendingSearch{tc.retry})
			res, err := response(client.Do(t.Context(), tc.method, tc.path, nil, nil))
			if err != nil {
				t.Fatal(err)
			}
			var body struct {
				RetryAfter int `json:"retry_after"`
			}
			if err := json.Unmarshal(res.Body, &body); err != nil {
				t.Fatal(err)
			}
			if res.Status != http.StatusAccepted || body.RetryAfter != tc.seconds {
				t.Fatalf("got %d %s, want 202 with %ds retry", res.Status, res.Body, tc.seconds)
			}
		})
	}
}

type rateLimitedPost struct {
	calls int
	err   *httpx.APIError
}

func (p *rateLimitedPost) Do(context.Context, *httpx.Request) (*httpx.Response, error) {
	p.calls++
	return &httpx.Response{Status: p.err.Status, Body: p.err.Body}, p.err
}

func TestAgeVerificationRateLimitResponse(t *testing.T) {
	for _, path := range []string{"/age-verification/verify/v2", "/age-verification/manual-review"} {
		t.Run(path, func(t *testing.T) {
			for _, tc := range []struct {
				name, body string
				delay      time.Duration
				want       string
			}{
				{"header only", "", 4 * time.Second, "4"},
				{"null body", "null", 4 * time.Second, "4"},
				{"header wins", `{"retry_after":1.5,"message":"wait","extra":{"id":9007199254740993}}`, 3 * time.Second, "3"},
				{"body fallback", `{"retry_after":0.25}`, 250 * time.Millisecond, "0.25"},
				{"missing delay", `{"message":"wait"}`, 0, ""},
			} {
				t.Run(tc.name, func(t *testing.T) {
					post := &rateLimitedPost{err: &httpx.APIError{
						Status: http.StatusTooManyRequests, RetryAfter: tc.delay, Body: []byte(tc.body),
					}}
					res, err := response(rest.New(post).Do(t.Context(), http.MethodPost, path, nil, nil))
					if err != nil {
						t.Fatal(err)
					}
					if post.calls != 1 || res.Status != http.StatusTooManyRequests {
						t.Fatalf("got %d calls and status %d, want one call and 429", post.calls, res.Status)
					}
					var fields map[string]json.RawMessage
					if err := json.Unmarshal(res.Body, &fields); err != nil {
						t.Fatal(err)
					}
					if string(fields["retry_after"]) != tc.want {
						t.Errorf("response = %s, want retry_after %q", res.Body, tc.want)
					}
					if tc.name == "header wins" && (string(fields["message"]) != `"wait"` || string(fields["extra"]) != `{"id":9007199254740993}`) {
						t.Errorf("lost rate-limit details: %s", res.Body)
					}
				})
			}
		})
	}
}

func TestStoreChannelApplicationLabels(t *testing.T) {
	const route = "/guilds/42/applications"
	guild, ok := guildApplicationRoute(route)
	if !ok || guild != "42" || privateGameRoute(route) {
		t.Fatal("store application picker route unavailable")
	}
	raw := json.RawMessage(`[{"id":"61","name":"Game","guild_id":"42","secret":"private","team":{"members":[{}]},"bot":{"token":"private"}}]`)
	if got, err := storeChannelApplications(raw, guild); err != nil || string(got) != `[{"id":"61","name":"Game","guild_id":"42"}]` {
		t.Fatalf("store application projection = %s, %v", got, err)
	}
	for _, malformed := range []string{"null", `[{"id":"61","name":"Game","guild_id":"43"}]`, `[{"name":"Game"}]`} {
		if got, err := storeChannelApplications(json.RawMessage(malformed), guild); err == nil || got != nil {
			t.Errorf("accepted invalid application: %s", got)
		}
	}
}

type channelReply struct {
	status int
	body   string
}

func (r channelReply) Do(context.Context, *httpx.Request) (*httpx.Response, error) {
	return &httpx.Response{Status: r.status, Body: []byte(r.body)}, nil
}

func TestChannelHTTPStatus(t *testing.T) {
	for _, tc := range []struct {
		method, path string
		reply        channelReply
		want         string
	}{
		{"POST", "/guilds/42/channels", channelReply{http.StatusCreated, `{"id":"61"}`}, `{"id":"61"}`},
		{"POST", "/guilds/42/channels", channelReply{http.StatusOK, `{}`}, `{}`},
		{"PUT", "/channels/61/voice-status", channelReply{http.StatusNoContent, ""}, "null"},
	} {
		response, err := statusResponse(rest.New(tc.reply).DoWithStatus(t.Context(), tc.method, tc.path, nil, nil))
		if err != nil || response.Status != tc.reply.status || string(response.Body) != tc.want {
			t.Fatalf("%s: %d %s, %v", tc.path, response.Status, response.Body, err)
		}
	}
}

func TestDeveloperApplicationIDs(t *testing.T) {
	raw := json.RawMessage(`[{"id":"1400000000000081000","secret":"private","team":{"members":[{}]}},{"id":"42","bot":{"token":"private"}}]`)
	if got, err := developerApplicationIDs(raw); err != nil || string(got) != `[{"id":"1400000000000081000"},{"id":"42"}]` {
		t.Fatalf("developer application projection = %s, %v", got, err)
	}
	for _, malformed := range []string{"null", `{}`, `[{"id":"42"},{}]`, `[{"id":"not-an-id"}]`} {
		if got, err := developerApplicationIDs(json.RawMessage(malformed)); err == nil || got != nil {
			t.Errorf("accepted malformed ownership list: %s", got)
		}
	}
}

func TestDeveloperActivityShelf(t *testing.T) {
	raw := json.RawMessage(`{"applications":[
		{"id":"31","name":"Server only","embedded_surfaces":[1]},
		{"id":"42","name":"Workbench","embedded_surfaces":[0],"secret":"private","team":{"members":[{}]},
		 "bot":{"token":"private"},"embedded_activity_config":{"application_id":"42","requires_age_gate":true,"supported_platforms":["web"],"url":"private"}},
		{"id":"43","name":"Other app","embedded_surfaces":[0,1]}],
		"assets":{"31":[{"id":"1","name":"embedded_cover"}],"42":[{"id":"2","name":"other"},{"id":"3","name":"embedded_cover","url":"private"}]}}`)
	got, err := developerActivityShelf(raw)
	want := `[{"id":"42","name":"Workbench","embedded_surfaces":[0],"embedded_activity_config":{"application_id":"42","requires_age_gate":true,"supported_platforms":["web"]},"cover_id":"3"},{"id":"43","name":"Other app","embedded_surfaces":[0,1]}]`
	if err != nil || string(got) != want {
		t.Fatalf("developer activity projection = %s, %v", got, err)
	}
	for _, malformed := range []string{
		`{}`, `{"applications":null}`, `{"applications":[{"name":"No ID","embedded_surfaces":[0]}]}`,
		`{"applications":[{"id":"42","name":"A","embedded_surfaces":[0],"embedded_activity_config":{"application_id":"43"}}]}`,
		`{"applications":[{"id":"42","name":"A","embedded_surfaces":[0]},{"id":"42","name":"B","embedded_surfaces":[0]}]}`,
	} {
		if data, err := developerActivityShelf(json.RawMessage(malformed)); err == nil || data != nil {
			t.Errorf("accepted malformed shelf: %s", data)
		}
	}
}

func TestDeveloperActivityShelfMedia(t *testing.T) {
	const raw = `{"applications":[
		{"id":"42","name":"Draft","embedded_surfaces":[0],"embedded_activity_config":{
			"supported_platforms":["web"],"activity_preview_video_asset_id":"18014398509481985",
			"client_platform_config":{"ios":{"label_type":1},"web":{"label_type":2,"release_phase":"private",
				"label_from":"2026-03-01T01:00:00.123000+01:00","label_until":"2026-03-01T00:01:00Z"}}}},
		{"id":"43","name":"Other","embedded_surfaces":[0],"embedded_activity_config":{
			"supported_platforms":["web"],"activity_preview_video_asset_id":null,
			"client_platform_config":{"web":{"label_type":1,"label_from":"private","label_until":"2026-03-02T00:00:00Z"}}}}]}`
	got, err := developerActivityShelf(json.RawMessage(raw))
	want := `[{"id":"42","name":"Draft","embedded_surfaces":[0],"embedded_activity_config":{"supported_platforms":["web"],` +
		`"activity_preview_video_asset_id":"18014398509481985","client_platform_config":{"web":{"label_type":2,` +
		`"label_from":"2026-03-01T01:00:00.123000+01:00","label_until":"2026-03-01T00:01:00Z"}}}},` +
		`{"id":"43","name":"Other","embedded_surfaces":[0],"embedded_activity_config":{"supported_platforms":["web"]}}]`
	if err != nil || string(got) != want {
		t.Fatalf("developer banner projection = %s, %v", got, err)
	}
}

func TestComposerMessageReference(t *testing.T) {
	for _, tc := range []struct{ name, input, want string }{
		{"DM reply", `{"channel_id":"11","message_id":"22"}`, `{"channel_id":"11","message_id":"22"}`},
		{"guild reply", `{"guild_id":"33","channel_id":"11","message_id":"22","fail_if_not_exists":false}`, `{"guild_id":"33","channel_id":"11","message_id":"22","fail_if_not_exists":false}`},
		{"DM forward", `{"type":1,"channel_id":"11","message_id":"22"}`, `{"guild_id":null,"channel_id":"11","message_id":"22","type":1}`},
		{"one attachment", `{"type":1,"channel_id":"11","message_id":"22","forward_only":{"attachment_ids":["44"]}}`, `{"guild_id":null,"channel_id":"11","message_id":"22","type":1,"forward_only":{"attachment_ids":["44"]}}`},
		{"first embed", `{"type":1,"channel_id":"11","message_id":"22","forward_only":{"embed_indices":[0]}}`, `{"guild_id":null,"channel_id":"11","message_id":"22","type":1,"forward_only":{"embed_indices":[0]}}`},
		{"partial forward", `{"type":1,"guild_id":"33","channel_id":"11","message_id":"22","forward_only":{"attachment_ids":["44"],"embed_indices":[0]}}`, `{"guild_id":"33","channel_id":"11","message_id":"22","type":1,"forward_only":{"attachment_ids":["44"],"embed_indices":[0]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var in SendMessageInput
			if err := json.Unmarshal([]byte(`{"message_reference":`+tc.input+`}`), &in); err != nil {
				t.Fatal(err)
			}
			got, err := json.Marshal(in.MessageReference)
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != tc.want {
				t.Errorf("message_reference = %s, want %s", got, tc.want)
			}
		})
	}
}

func TestRejectInvalidReference(t *testing.T) {
	for _, ref := range []string{
		`{}`, `{"message_id":"0"}`, `{"type":1,"message_id":"22"}`, `{"type":2,"message_id":"22"}`, `{"message_id":"invalid"}`,
		`{"type":0,"message_id":"22","forward_only":{"embed_indices":[0]}}`,
		`{"type":1,"channel_id":"11","message_id":"22","forward_only":{}}`,
		`{"type":1,"channel_id":"11","message_id":"22","forward_only":{"attachment_ids":[]}}`,
		`{"type":1,"channel_id":"11","message_id":"22","forward_only":{"attachment_ids":["0"]}}`,
		`{"type":1,"channel_id":"11","message_id":"22","forward_only":{"embed_indices":[-1]}}`,
	} {
		var in SendMessageInput
		if err := json.Unmarshal([]byte(`{"message_reference":`+ref+`}`), &in); err == nil {
			t.Errorf("accepted invalid reference %s", ref)
		}
	}
}
