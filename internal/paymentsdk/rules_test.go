package paymentsdk

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

func TestIsolationRulesExemptOnlyTheApp(t *testing.T) {
	document := "http://127.0.0.1:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html"
	source, err := IsolationRuleList("wails://wails.localhost", document)
	if err != nil {
		t.Fatal(err)
	}
	var rules []struct {
		Trigger struct {
			URLFilter     string   `json:"url-filter"`
			CaseSensitive bool     `json:"url-filter-is-case-sensitive"`
			UnlessFrame   []string `json:"unless-frame-url"`
			ResourceType  []string `json:"resource-type"`
		} `json:"trigger"`
		Action struct {
			Type string `json:"type"`
		} `json:"action"`
	}
	if err := json.Unmarshal([]byte(source), &rules); err != nil {
		t.Fatal(err)
	}
	blocked := func(target, frame, resourceType string) bool {
		blocked := false
		for _, rule := range rules {
			if len(rule.Trigger.UnlessFrame) == 0 {
				t.Fatalf("rule %q applies to the app", rule.Trigger.URLFilter)
			}
			exempt := false
			for _, pattern := range rule.Trigger.UnlessFrame {
				exempt = exempt || regexp.MustCompile(pattern).MatchString(frame)
			}
			matchesType := len(rule.Trigger.ResourceType) == 0
			for _, kind := range rule.Trigger.ResourceType {
				if kind == resourceType {
					matchesType = true
				}
			}
			pattern := rule.Trigger.URLFilter
			if !rule.Trigger.CaseSensitive {
				pattern = "(?i)" + pattern
			}
			if !exempt && matchesType && regexp.MustCompile(pattern).MatchString(target) {
				blocked = rule.Action.Type == "block"
			}
		}
		return blocked
	}
	for _, target := range []string{
		"wails://wails.localhost/wails/runtime.js", "wails://wails.localhost/wails/runtime", "http://127.0.0.1:43817/api/users/@me", "http://127.0.0.1:43817/other/host.js",
		"wails:/runtime", "wails:///runtime", "wails:/wails/runtime", "wails:///wails/runtime",
		"WaIlS:/wails/runtime", "WAILS://localhost/wails/runtime", "wails://localhost/%77ails/runtime", "wails://localhost/wails%2Fruntime", "wails:runtime",
		"https://wails.localhost/private", "https://localhost/", "https://intranet/", "https://service.local/", "https://192.168.1.1/", "https://10.0.0.1/", "https://[::1]/", "http://169.254.169.254/",
	} {
		if !blocked(target, document, "raw") {
			t.Errorf("lease can reach protected destination %q", target)
		}
		if blocked(target, "wails://wails.localhost/", "raw") {
			t.Errorf("SDK rules block the main document at %q", target)
		}
	}
	if blocked(document, "wails://wails.localhost/", "document") {
		t.Fatal("initial SDK document is blocked")
	}
	module := strings.Replace(document, "index.html", "host.js", 1)
	if blocked(module, document, "script") {
		t.Fatal("SDK document cannot bootstrap its module")
	}
	for _, target := range []string{
		strings.Replace(module, "host.js", "HOST.js", 1),
		strings.Replace(module, "host.js", "%68ost.js", 1),
		module + "?endpoint=api",
		module + "/other",
	} {
		if !blocked(target, document, "script") {
			t.Errorf("module exception permits a different script URL: %q", target)
		}
	}
	if other := strings.Replace(module, "43817", "43818", 1); blocked(other, other, "script") {
		t.Error("one lease blocks the module of another")
	}
	for _, target := range []string{document, module, module + "?endpoint=api"} {
		if !blocked(target, document, "raw") {
			t.Errorf("module exception permits a non-script request: %q", target)
		}
	}
	for _, target := range []string{"https://js.stripe.com/v3/", "https://issuer.bank.example/authenticate"} {
		if blocked(target, document, "document") {
			t.Errorf("required resource blocked: %q", target)
		}
	}
	for _, frame := range []string{"about:blank", "https://newassets.hcaptcha.com/frame", "data:text/html,x", "wails://wails.localhost.example/", "https://example.org/?wails://wails.localhost/"} {
		if !blocked("https://localhost/", frame, "raw") {
			t.Errorf("frame %q can reach local services", frame)
		}
	}
}

func TestIsolationRulesRejectNonLeaseURLs(t *testing.T) {
	for _, document := range []string{
		"http://localhost:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html", "https://127.0.0.1:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html", "http://127.0.0.1/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html",
		"http://127.0.0.1:43817/short/index.html", "http://127.0.0.1:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/host.js", "http://127.0.0.1:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html?callback=run", "http://127.0.0.1:43817/ABCDEFGHIJKLMNOPQRSTUVWXYZ/index.html#fragment",
	} {
		if _, err := IsolationRuleList("wails://wails.localhost", document); err == nil {
			t.Errorf("accepted non-lease URL %q", document)
		}
	}
}
