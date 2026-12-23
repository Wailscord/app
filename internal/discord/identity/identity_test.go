package identity

import (
	"encoding/base64"
	"encoding/json"
	"math/rand/v2"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

var testHost = Host{
	OSVersion:          "27.2.1",
	KernelRelease:      "27.2.0",
	Arch:               "arm64",
	AppArch:            "arm64",
	PreferredLanguages: []string{"sk-SK", "en", "fr", "sk", "es-419"},
	Timezone:           "Europe/Bratislava",
}

type clock struct{ t time.Time }

func (c *clock) now() time.Time          { return c.t }
func (c *clock) advance(d time.Duration) { c.t = c.t.Add(d) }

func newTestIdentity(t *testing.T, statePath string) (*Identity, *clock) {
	t.Helper()
	clk := &clock{t: time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)}
	id, err := New(Pinned, Options{Host: &testHost, StatePath: statePath, Now: clk.now, Random: rand.NewChaCha8([32]byte{1})})
	if err != nil {
		t.Fatal(err)
	}
	return id, clk
}

func keys(t *testing.T, raw []byte) []string {
	t.Helper()
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	if _, err := dec.Token(); err != nil {
		t.Fatal(err)
	}
	var out []string
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, tok.(string))
		var skip json.RawMessage
		if err := dec.Decode(&skip); err != nil {
			t.Fatal(err)
		}
	}
	return out
}

var baseKeys = []string{
	"os", "browser", "release_channel", "client_version", "os_version", "os_version_is_release", "os_sdk_version",
	"os_arch", "app_arch", "system_locale", "has_client_mods", "client_launch_id", "browser_user_agent",
	"browser_version", "client_build_number", "native_build_number", "client_event_source",
}

func TestSuperProperties(t *testing.T) {
	id, _ := newTestIdentity(t, "")
	id.SetAuthToken("token")
	raw := id.SuperProperties()

	want := append(slices.Clone(baseKeys), "launch_signature", "client_heartbeat_session_id", "client_app_state")
	if got := keys(t, raw); !slices.Equal(got, want) {
		t.Fatalf("keys = %v\nwant %v", got, want)
	}
	var p map[string]any
	if err := json.Unmarshal(raw, &p); err != nil {
		t.Fatal(err)
	}
	fixed := map[string]any{
		"os":                    "Mac OS X",
		"browser":               "Discord Client",
		"release_channel":       "stable",
		"client_version":        "0.0.429",
		"os_version":            "27.2.1",
		"os_version_is_release": true,
		"os_sdk_version":        "27",
		"os_arch":               "arm64",
		"app_arch":              "arm64",
		"system_locale":         "sk",
		"has_client_mods":       false,
		"browser_user_agent":    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) discord/0.0.429 Chrome/152.0.7977.169 Electron/44.13.2 Safari/537.36",
		"browser_version":       "44.13.2",
		"client_build_number":   float64(700444),
		"native_build_number":   float64(101988),
		"client_event_source":   nil,
		"client_app_state":      "focused",
	}
	for k, v := range fixed {
		if p[k] != v {
			t.Errorf("%s = %#v, want %#v", k, p[k], v)
		}
	}
	uuid := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	for _, k := range []string{"client_launch_id", "launch_signature", "client_heartbeat_session_id"} {
		if s, _ := p[k].(string); !uuid.MatchString(s) {
			t.Errorf("%s = %q, want a v4 UUID", k, p[k])
		}
	}
	dec, err := base64.StdEncoding.DecodeString(id.SuperPropertiesBase64())
	if err != nil || string(dec) != string(id.SuperProperties()) {
		t.Errorf("SuperPropertiesBase64 does not decode to SuperProperties: %v", err)
	}
}

func TestSuperPropertiesKeepFirstInsertionOrder(t *testing.T) {
	id, clk := newTestIdentity(t, "")
	first := keys(t, id.SuperProperties())
	if want := append(slices.Clone(baseKeys), "launch_signature", "client_app_state"); !slices.Equal(first, want) {
		t.Fatalf("keys = %v\nwant %v", first, want)
	}
	id.SetAuthToken("token")
	got := keys(t, id.SuperProperties())
	if want := append(slices.Clone(baseKeys), "launch_signature", "client_app_state", "client_heartbeat_session_id"); !slices.Equal(got, want) {
		t.Fatalf("keys = %v\nwant %v", got, want)
	}
	id.SetAppFocused(false)
	clk.advance(31 * time.Minute)
	raw := id.SuperProperties()
	if strings.Contains(string(raw), "client_heartbeat_session_id") {
		t.Fatalf("expired session still sent: %s", raw)
	}
	if !strings.Contains(string(raw), `"client_app_state":"unfocused"`) {
		t.Fatalf("app state not updated: %s", raw)
	}
}

func TestHeartbeatSessionLifecycle(t *testing.T) {
	statePath := filepath.Join(t.TempDir(), "identity.json")
	id, clk := newTestIdentity(t, statePath)
	if _, _, ok := id.HeartbeatSession(); ok {
		t.Fatal("session exists before login")
	}
	id.SetAuthToken("token")
	s1, created, ok := id.HeartbeatSession()
	if !ok || !created.Equal(clk.t.Truncate(time.Millisecond)) {
		t.Fatalf("no session after becoming active: %v %v", s1, created)
	}

	for range 8 {
		clk.advance(10 * time.Minute)
		id.SuperProperties()
	}
	if s, _, _ := id.HeartbeatSession(); s != s1 {
		t.Fatalf("active session rotated: %s -> %s", s1, s)
	}

	again, err := New(Pinned, Options{Host: &testHost, StatePath: statePath, Now: clk.now, Random: rand.NewChaCha8([32]byte{2})})
	if err != nil {
		t.Fatal(err)
	}
	if s, _, _ := again.HeartbeatSession(); s != s1 {
		t.Fatalf("persisted session = %q, want %q", s, s1)
	}

	id.SetAppFocused(false)
	clk.advance(30 * time.Minute)
	if _, _, ok := id.HeartbeatSession(); ok {
		t.Fatal("session alive after 30 idle minutes")
	}
	id.SetAppFocused(true)
	s2, _, ok := id.HeartbeatSession()
	if !ok || s2 == s1 {
		t.Fatalf("session after refocus = %q (ok %v), want a new one", s2, ok)
	}

	id.SetAuthToken("other")
	if s3, _, _ := id.HeartbeatSession(); s3 == s2 {
		t.Fatal("session kept across account switch")
	}

	id.SetLocation("/login")
	id.SetAuthToken("third")
	if _, _, ok := id.HeartbeatSession(); ok {
		t.Fatal("session created on /login")
	}
}

func TestInstallationRotationRejectsLateResponses(t *testing.T) {
	path := filepath.Join(t.TempDir(), "identity.json")
	id, _ := newTestIdentity(t, path)
	for _, pair := range [][2]string{
		{"", "first"}, {"first", "current"}, {"first", "late"}, {"", "late-initial"}, {"current", ""},
	} {
		if err := id.SetInstallationID(pair[0], pair[1]); err != nil {
			t.Fatal(err)
		}
	}
	reloaded, _ := newTestIdentity(t, path)
	if id.InstallationID() != "current" || reloaded.InstallationID() != "current" {
		t.Fatal("late or empty installation response replaced the accepted rotation")
	}
}

func TestIdentifyProperties(t *testing.T) {
	id, _ := newTestIdentity(t, "")
	if err := id.SetInstallationID("", "1234.abcd"); err != nil {
		t.Fatal(err)
	}
	fast, installation := id.IdentifyProperties()
	if got, want := keys(t, fast), append(slices.Clone(baseKeys), "is_fast_connect", "installation_id"); !slices.Equal(got, want) {
		t.Fatalf("fast connect keys = %v\nwant %v", got, want)
	}
	var fp, sp map[string]any
	if err := json.Unmarshal(fast, &fp); err != nil {
		t.Fatal(err)
	}
	if fp["is_fast_connect"] != true || fp["installation_id"] != "1234.abcd" || installation != fp["installation_id"] {
		t.Fatalf("fast connect values: %s", fast)
	}
	if err := json.Unmarshal(id.SuperProperties(), &sp); err != nil {
		t.Fatal(err)
	}
	if fp["client_launch_id"] == sp["client_launch_id"] {
		t.Error("fast connect shares the main bundle's client_launch_id")
	}

	full, installation := id.GatewayIdentifyProperties("COLD_START")
	want := append(slices.Clone(baseKeys), "launch_signature", "client_app_state", "is_fast_connect", "gateway_connect_reasons", "installation_id")
	if got := keys(t, full); !slices.Equal(got, want) {
		t.Fatalf("gateway identify keys = %v\nwant %v", got, want)
	}
	if installation != "1234.abcd" || !strings.Contains(string(full), `"is_fast_connect":false,"gateway_connect_reasons":"COLD_START"`) {
		t.Fatalf("gateway identify values: %s", full)
	}
}

var libdiscoreSignatures = []string{
	"310e8aa7-436c-4611-9240-b932b66c24c8",
	"96350941-7404-4719-9d18-f7163628c39b",
	"8315a108-700b-440c-811c-aa30d626c4b1",
	"9f5cad66-962d-4487-8d16-fe21b614b12e",
	"264ba9eb-b50f-4669-9238-5180c0b62199",
}

func uuidBytes(t *testing.T, s string) [16]byte {
	t.Helper()
	var b [16]byte
	h := strings.ReplaceAll(s, "-", "")
	for i := range b {
		var v byte
		for _, c := range h[2*i : 2*i+2] {
			v <<= 4
			switch {
			case c >= '0' && c <= '9':
				v |= byte(c - '0')
			default:
				v |= byte(c-'a') + 10
			}
		}
		b[i] = v
	}
	return b
}

func TestLaunchSignature(t *testing.T) {
	check := func(s string) {
		b := uuidBytes(t, s)
		for i := range b {
			if b[i]&launchSignatureMask[i] != 0 {
				t.Errorf("%s has mod bits set in byte %d", s, i)
			}
		}
		if b[6]>>4 != 4 || b[8]>>6 != 2 {
			t.Errorf("%s is not a version 4 UUID", s)
		}
	}
	for _, s := range libdiscoreSignatures {
		check(s)
	}
	r := rand.NewChaCha8([32]byte{3})
	seen := map[string]bool{}
	for range 200 {
		s, err := newLaunchSignature(r)
		if err != nil {
			t.Fatal(err)
		}
		check(s)
		seen[s] = true
	}
	if len(seen) != 200 {
		t.Errorf("got %d distinct signatures from 200 draws", len(seen))
	}
}

func TestLocales(t *testing.T) {
	tests := []struct {
		preferred []string
		languages []string
		discord   string
	}{
		{[]string{"sk-SK", "en", "sk"}, []string{"sk", "sk-SK", "en"}, "en-US"},
		{[]string{"en-US", "de"}, []string{"en-US", "de"}, "en-US"},
		{[]string{"en-GB"}, []string{"en-GB"}, "en-GB"},
		{[]string{"de-AT", "en"}, []string{"de", "de-AT", "en"}, "de"},
		{[]string{"zh-Hant-TW"}, []string{"zh-TW", "zh-Hant-TW"}, "zh-TW"},
		{[]string{"pt-BR"}, []string{"pt-BR"}, "pt-BR"},
		{[]string{"es-MX"}, []string{"es-419", "es-MX"}, "es-419"},
		{[]string{"xx-YY", "fr-FR"}, []string{"fr", "xx-YY", "fr-FR"}, "fr"},
	}
	for _, tt := range tests {
		got := navigatorLanguages(tt.preferred)
		if !slices.Equal(got, tt.languages) {
			t.Errorf("navigatorLanguages(%v) = %v, want %v", tt.preferred, got, tt.languages)
		}
		if d := discordLocale(got[0]); d != tt.discord {
			t.Errorf("discordLocale(%q) = %q, want %q", got[0], d, tt.discord)
		}
	}
	langs := []string{"sk", "sk-SK", "en", "fr", "de", "zh-Hans", "zh-Hant", "ja", "es", "it", "nl", "ko"}
	want := "sk,sk-SK;q=0.9,en;q=0.8,fr;q=0.7,de;q=0.6,zh-Hans;q=0.5,zh-Hant;q=0.4,ja;q=0.3,es;q=0.2,it;q=0.1,nl;q=0.1,ko;q=0.1"
	if got := acceptLanguage(langs); got != want {
		t.Errorf("acceptLanguage = %q\nwant %q", got, want)
	}
}

func TestInterfaceLocale(t *testing.T) {
	id, _ := newTestIdentity(t, "")
	for input, want := range map[string]string{"ja": "ja", "de-AT": "de", "": "en-US", "ja\r\nOther: text": "en-US"} {
		id.SetLocale(input)
		if got := id.Locale(); got != want {
			t.Errorf("interface locale %q = %q, want %q", input, got, want)
		}
	}
}

func TestUserAgentAndClientHints(t *testing.T) {
	id, _ := newTestIdentity(t, "")
	if got, want := id.SecCHUA(), `"Not?A_Brand";v="24", "Chromium";v="152"`; got != want {
		t.Errorf("SecCHUA = %s, want %s", got, want)
	}
	if got, want := id.Referer(), "https://discord.com/channels/@me"; got != want {
		t.Errorf("Referer = %s, want %s", got, want)
	}
	id.SetLocation("/channels/1/2")
	if got, want := id.Referer(), "https://discord.com/channels/1/2"; got != want {
		t.Errorf("Referer = %s, want %s", got, want)
	}
}

func TestParseDefaultsArray(t *testing.T) {
	in := "(\n    \"sk-SK\",\n    en,\n    \"zh-Hans\"\n)\n"
	if got, want := parseDefaultsArray(in), []string{"sk-SK", "en", "zh-Hans"}; !slices.Equal(got, want) {
		t.Errorf("parseDefaultsArray = %v, want %v", got, want)
	}
}

func TestReferenceHostKeepsLocalLanguagesAndTimezone(t *testing.T) {
	for _, tc := range []struct {
		name      string
		languages []string
		timezone  string
		locale    string
		zone      string
	}{
		{"local values", []string{"sk-SK", "cs-CZ"}, "Europe/Bratislava", "sk", "Europe/Bratislava"},
		{"unknown values", nil, "", "en-US", "UTC"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			host := referenceHost(tc.languages, tc.timezone)
			id, err := New(Pinned, Options{Host: &host})
			if err != nil {
				t.Fatal(err)
			}
			got := id.Host()
			if got.OSVersion != referenceMac.OSVersion || got.Arch != referenceMac.Arch || got.Timezone != tc.zone || id.languages[0] != tc.locale {
				t.Fatalf("host = %+v, languages = %v; want zone %q and locale %q", got, id.languages, tc.zone, tc.locale)
			}
		})
	}
	if referenceMac.PreferredLanguages != nil || referenceMac.Timezone != "" {
		t.Fatal("the reference Mac kept local values")
	}
}

func TestLocaleLanguages(t *testing.T) {
	for _, tc := range []struct {
		name string
		env  map[string]string
		want []string
	}{
		{"none", nil, nil},
		{"C", map[string]string{"LANG": "C.UTF-8", "LANGUAGE": "sk"}, nil},
		{"region", map[string]string{"LANG": "sk_SK.UTF-8"}, []string{"sk-SK"}},
		{"priority list", map[string]string{"LANG": "en_US.UTF-8", "LANGUAGE": "sk_SK:cs:en_US"}, []string{"sk-SK", "cs", "en-US"}},
		{"override", map[string]string{"LANG": "en_US.UTF-8", "LC_ALL": "de_AT@euro"}, []string{"de-AT"}},
		{"script", map[string]string{"LC_MESSAGES": "sr_RS@latin"}, []string{"sr-Latn-RS"}},
	} {
		if got := localeLanguages(func(name string) string { return tc.env[name] }); !slices.Equal(got, tc.want) {
			t.Errorf("%s: localeLanguages() = %v; want %v", tc.name, got, tc.want)
		}
	}
}
