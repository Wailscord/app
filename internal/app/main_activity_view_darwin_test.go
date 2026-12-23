//go:build darwin && !ios && cgo && !server

package app

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

func TestMainActivityNativeResponseBoundary(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	var v mainActivityView
	for _, n := range []int{65537, mainActivityReplyLimit, mainActivityReplyLimit + 1} {
		packet := []byte(`["` + strings.Repeat("x", n-4) + `"]`)
		err := v.post(ctx, 1, packet)
		if err == nil || (err == context.Canceled) != (n <= mainActivityReplyLimit) {
			t.Fatalf("wrong native reply boundary at %d bytes: %v", n, err)
		}
	}
}

func TestMainActivityGuestBoundary(t *testing.T) {
	validMainActivityGuest := mainActivityLocation{}.validGuest
	const origin = "https://123456789012345678.discordsays.com"
	const frame = "4cf672d0-c08d-41c5-acc1-7646836c98a2"
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	q, err := prefs.query(frame, MainActivityLink{})
	if err != nil {
		t.Fatal(err)
	}
	q.Set("discord_proxy_ticket", "a+b/c=d&k")
	guest := origin + "/?" + q.Encode()
	if !validMainActivityGuest(origin, guest) {
		t.Fatal("rejected a desktop guest with an encoded ticket")
	}
	link := MainActivityLink{CustomID: "a&channel_id=7#fragment+%20", ReferrerID: "123"}
	linked, err := prefs.query(frame, link)
	if err != nil {
		t.Fatal(err)
	}
	linked.Set("discord_proxy_ticket", "ticket")
	if !validMainActivityGuest(origin, origin+"/?"+linked.Encode()) {
		t.Fatal("rejected encoded launch data")
	}
	for key, values := range map[string][]string{
		"custom_id": {"", "x\u202e", "\xff", strings.Repeat("a", 65)}, "referrer_id": {"", "0", "0123", "18446744073709551616"},
		"guild_id": {"42"}, "channel_id": {"42"}, "interaction_id": {"42"}, "customId": {"other"},
	} {
		for _, value := range values {
			q.Set(key, value)
			if validMainActivityGuest(origin, origin+"/?"+q.Encode()) {
				t.Errorf("accepted %s=%q", key, value)
			}
			q.Del(key)
		}
	}
	for _, key := range []string{"custom_id", "referrer_id"} {
		q.Add(key, "42")
		q.Add(key, "42")
		if validMainActivityGuest(origin, origin+"/?"+q.Encode()) {
			t.Errorf("accepted duplicate %s", key)
		}
		q.Del(key)
	}
	for _, other := range []string{
		"https://123456789012345678.discordsays.com.example", "https://123456789012345678.discordsays.com:443",
		"https://user@123456789012345678.discordsays.com", "https://0.discordsays.com", "https://0123.discordsays.com",
		"https://18446744073709551616.discordsays.com", "http://123456789012345678.discordsays.com", "null",
	} {
		if validMainActivityGuest(other, strings.Replace(guest, origin, other, 1)) {
			t.Errorf("accepted noncanonical activity origin %q", other)
		}
	}
	for name, changed := range map[string]string{
		"other app":       strings.Replace(guest, "123456", "987654", 1),
		"custom path":     strings.Replace(guest, "/?", "/another/?", 1),
		"fragment":        guest + "#other",
		"missing ticket":  strings.Replace(guest, "a%2Bb%2Fc%3Dd%26k", "", 1),
		"duplicate field": strings.Replace(guest, "surface=0", "surface=0&surface=1", 1),
		"channel":         strings.Replace(guest, "?", "?channel_id=42&", 1),
		"instance":        strings.Replace(guest, "example-cl-instance", "gateway", 1),
		"slot as frame":   strings.Replace(guest, frame, "main%3A123456789012345678", 1),
		"wrong version":   strings.Replace(guest, "-41c5-", "-71c5-", 1),
		"wrong variant":   strings.Replace(guest, "-acc1-", "-0cc1-", 1),
	} {
		if validMainActivityGuest(origin, changed) {
			t.Errorf("accepted guest with %s", name)
		}
	}
}

func TestMainActivityShimBinding(t *testing.T) {
	const origin = "https://42.discordsays.com"
	const frame = "4cf672d0-c08d-41c5-acc1-7646836c98a2"
	for _, enabled := range []bool{false, true} {
		prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100, ShimV2: enabled}
		q, err := prefs.query(frame, MainActivityLink{})
		if err != nil {
			t.Fatal(err)
		}
		loc := mainActivityLocation{shimV2: enabled}
		q.Set("discord_proxy_ticket", "ticket")
		if !loc.validGuest(origin, origin+"/?"+q.Encode()) {
			t.Fatal("rejected selected shim")
		}
		r := mainActivityRPC{host: &mainActivityHost{query: q, location: loc}}
		hello, _ := r.handle("loaded")
		want := "1"
		if enabled {
			want = "2"
		}
		if hello[0][1].(map[string]string)["discord_shim"] != want {
			t.Fatal("HELLO omitted the selected shim")
		}
		for _, bad := range []string{"", "02", "3", activityShimVersion(!enabled)} {
			q.Set("discord_shim", bad)
			if loc.validGuest(origin, origin+"/?"+q.Encode()) {
				t.Fatalf("accepted unassigned shim %q", bad)
			}
		}
		q["discord_shim"] = []string{want, want}
		if loc.validGuest(origin, origin+"/?"+q.Encode()) {
			t.Fatal("accepted duplicate shim")
		}
	}
}

func TestMainActivityFrameRefreshBoundary(t *testing.T) {
	const origin = "https://42.discordsays.com"
	const frame = "4cf672d0-c08d-41c5-acc1-7646836c98a2"
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100, FrameRefresh: true}
	for _, loc := range []mainActivityLocation{
		{}, {channelID: 45, guildID: 46, surface: appChannelSurface}, {channelID: 45, guildID: 46, surface: voiceChannelSurface},
		{channelID: 47, instanceID: "pc:47:9", launchID: "9", locationID: "47"},
		{testOrigin: "http://localhost:3000", testURL: "http://localhost:3000/"},
	} {
		base := origin
		prefs.TestModeOrigin = loc.testOrigin
		if loc.testOrigin != "" {
			base = loc.testOrigin
		}
		q, err := prefs.query(frame, MainActivityLink{})
		if err != nil {
			t.Fatal(err)
		}
		if loc.channelID != 0 {
			loc.apply(q)
		}
		q.Set("discord_proxy_ticket", "ticket")
		valid := func() bool { return loc.validGuest(base, base+"/?"+q.Encode()) }
		refresh := loc.testOrigin == "" && loc.instanceID == ""
		if q.Has("discord_frame_refresh") != refresh || !valid() {
			t.Fatal("wrong refresh mode for guest")
		}
		q.Add("discord_frame_refresh", "true")
		if valid() {
			t.Fatal("accepted duplicate or inapplicable refresh hint")
		}
		q.Set("discord_frame_refresh", "false")
		if valid() {
			t.Fatal("accepted noncanonical refresh hint")
		}
	}
}

func TestMainActivityGuestBindsChannelIdentity(t *testing.T) {
	const origin = "https://42.discordsays.com"
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	for _, location := range []mainActivityLocation{
		{channelID: 45, guildID: 46, instanceID: "gc:45:7", launchID: "7", locationID: "45"},
		{channelID: 45, guildID: 46, instanceID: "gc:45:8", launchID: "8", locationID: "45", guildSpace: true},
		{channelID: 47, instanceID: "pc:47:9", launchID: "9", locationID: "47"},
		{channelID: 45, guildID: 46, surface: appChannelSurface},
		{channelID: 45, guildID: 46, surface: voiceChannelSurface},
	} {
		query, err := prefs.query("4cf672d0-c08d-41c5-acc1-7646836c98a2", MainActivityLink{CustomID: "room"})
		if err != nil {
			t.Fatal(err)
		}
		query.Set("discord_proxy_ticket", "ticket")
		url := func() string { return origin + "/?" + query.Encode() }
		if location.validGuest(origin, url()) {
			t.Fatal("channel guest accepted a contextless URL")
		}
		location.apply(query)
		if !location.validGuest(origin, url()) || (mainActivityLocation{}).validGuest(origin, url()) {
			t.Fatal("channel guest identity mismatch")
		}
		for _, key := range []string{"channel_id", "guild_id", "instance_id", "location_id", "launch_id", "surface"} {
			previous := query[key]
			query.Set(key, "49")
			if location.validGuest(origin, url()) {
				t.Fatalf("channel accepted a substituted %s", key)
			}
			if previous == nil {
				query.Del(key)
			} else {
				query[key] = previous
			}
		}
	}
}

func TestMainActivityDeveloperGuestBoundary(t *testing.T) {
	const origin = "http://localhost:3000"
	const configured = origin + "/dev/index.html?room=art#canvas"
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	q, err := prefs.query("4cf672d0-c08d-41c5-acc1-7646836c98a2", MainActivityLink{})
	if err != nil {
		t.Fatal(err)
	}
	q.Set("discord_proxy_ticket", "app-only-ticket")
	q.Set("room", "art")
	guest := origin + "/dev/index.html?" + q.Encode() + "#canvas"
	location := mainActivityLocation{testOrigin: origin, testURL: configured}
	if !location.validGuest(origin, guest) {
		t.Fatal("verified local developer guest lost its path, query or fragment")
	}
	if (mainActivityLocation{}).validGuest(origin, guest) {
		t.Fatal("renderer string granted an unverified origin")
	}
	for _, changed := range []string{
		strings.Replace(guest, "localhost:3000", "localhost:3001", 1),
		strings.Replace(guest, "/dev/index.html", "/other.html", 1),
		strings.Replace(guest, "room=art", "room=other", 1),
		strings.Replace(guest, "&room=art", "", 1),
		strings.Replace(guest, "#canvas", "#other", 1),
		strings.Replace(guest, "#canvas", "&unknown=grant#canvas", 1),
	} {
		if location.validGuest(origin, changed) {
			t.Fatalf("developer URL identity changed: %q", changed)
		}
	}
}

func TestMainActivityDeveloperNetworkIsolation(t *testing.T) {
	for _, origin := range []string{"https://localhost:3000", "http://localhost:3000", "https://[::1]:3000", "https://developer.example"} {
		policy, err := mainActivityViewRules("wails://app.example", origin)
		if err != nil {
			t.Fatal(err)
		}
		var rules []struct {
			Trigger struct {
				Filter string `json:"url-filter"`
			} `json:"trigger"`
			Action struct {
				Type string `json:"type"`
			} `json:"action"`
		}
		if err := json.Unmarshal([]byte(policy), &rules); err != nil {
			t.Fatal(err)
		}
		for raw, wantBlocked := range map[string]bool{
			origin + "/dev/index.html":          false,
			origin + "/wails/runtime":           true,
			origin + "/dmedia/private":          true,
			"https://localhost:3001/":           true,
			"https://another.example/":          true,
			"wails://app.example/wails/runtime": true,
		} {
			blocked := false
			for _, rule := range rules {
				if regexp.MustCompile("(?i)" + rule.Trigger.Filter).MatchString(raw) {
					blocked = rule.Action.Type == "block"
				}
			}
			if blocked != wantBlocked {
				t.Errorf("origin %q blocked(%q) = %v; want %v", origin, raw, blocked, wantBlocked)
			}
		}
	}
	for _, origin := range []string{"https://app.example", "http://remote.example"} {
		if _, err := mainActivityViewRules("wails://app.example", origin); err == nil {
			t.Fatalf("unsafe guest exception accepted: %s", origin)
		}
	}
}

func TestMainActivityNetworkIsolation(t *testing.T) {
	policy, err := mainActivityViewRules("wails://app.example", "https://123.discordsays.com")
	if err != nil {
		t.Fatal(err)
	}
	var rules []struct {
		Trigger struct {
			Filter string `json:"url-filter"`
		} `json:"trigger"`
		Action struct {
			Type string `json:"type"`
		} `json:"action"`
	}
	if err := json.Unmarshal([]byte(policy), &rules); err != nil {
		t.Fatal(err)
	}
	filters := make([]*regexp.Regexp, len(rules))
	for i, rule := range rules {
		filters[i] = regexp.MustCompile("(?i)" + rule.Trigger.Filter)
	}
	for raw, wantBlocked := range map[string]bool{
		"https://123.discordsays.com/":                  false,
		"https://123.discordsays.com/.proxy/game.js":    false,
		"wss://123.discordsays.com/play":                false,
		"https://123.discordsays.com/api/v10/science":   true,
		"https://123.discordsays.com/api/beaker?test=1": true,
		"https://123.discordsays.com.example/game.js":   true,
		"https://123.discordsays.com@other.example/":    true,
		"https://124.discordsays.com/":                  true,
		"https://123.discordsays.com:8443/":             true,
		"ws://123.discordsays.com/":                     true,
		"wss://localhost/":                              true,
		"wails://app.example/wails/runtime":             true,
		"file:///etc/hosts":                             true,
	} {
		var blocked bool
		for i, filter := range filters {
			if filter.MatchString(raw) {
				blocked = rules[i].Action.Type == "block"
			}
		}
		if blocked != wantBlocked {
			t.Errorf("blocked(%q) = %v; want %v", raw, blocked, wantBlocked)
		}
	}
}
