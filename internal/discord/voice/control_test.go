package voice

import "testing"

func TestEndpointURL(t *testing.T) {
	for endpoint, want := range map[string]string{
		"test.discord.media":                  "wss://test.discord.media/?v=9",
		"test.discord.media:443":              "wss://test.discord.media/?v=9",
		"test.discord.media:443/123":          "wss://test.discord.media/123/?v=9",
		"test.discord.media:2053/123":         "wss://test.discord.media:2053/123/?v=9",
		"test.discord.media:80/123":           "wss://test.discord.media/?v=9",
		"":                                    "",
		"test.discord.media:":                 "",
		"test.discord.media/":                 "",
		"test.discord.media/../a":             "",
		"test.discord.media?v=1":              "",
		"user@test.discord.media":             "",
		"test.discord.media.example.com":      "",
		"example.com/test.discord.media":      "",
		"test.discord.media:443/%2e%2e/admin": "",
	} {
		if got, err := endpointURL(endpoint); got != want || (err != nil) != (want == "") {
			t.Errorf("endpointURL(%q) = %q, %v; want %q", endpoint, got, err, want)
		}
	}
}
