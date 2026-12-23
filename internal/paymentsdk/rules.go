package paymentsdk

import (
	"encoding/json"
	"errors"
	"net/url"
	"regexp"

	"github.com/Wailscord/app/internal/paymentprivacy"
)

const resourceHostFilter = "^http://127[.]0[.]0[.]1:[0-9]+/[A-Z2-7]+/"

func IsolationRuleList(parentOrigin, documentURL string) (string, error) {
	parent, err := url.Parse(parentOrigin)
	if err != nil {
		return "", err
	}
	if origin, err := DocumentOrigin(parentOrigin); err != nil || origin != parentOrigin {
		return "", errors.New("invalid payment parent origin")
	}
	document, err := url.Parse(documentURL)
	if err != nil || document.Scheme != "http" || document.Hostname() != "127.0.0.1" || document.Port() == "" || document.User != nil || document.RawQuery != "" || document.ForceQuery || document.Fragment != "" || document.RawPath != "" {
		return "", errors.New("invalid payment document URL")
	}
	base, name := splitResourcePath(document.Path)
	if base == "" || name != "index.html" {
		return "", errors.New("invalid payment document path")
	}
	encoded, err := paymentprivacy.ChildRuleList(parent.Hostname())
	if err != nil {
		return "", err
	}
	type trigger struct {
		URLFilter     string   `json:"url-filter"`
		CaseSensitive bool     `json:"url-filter-is-case-sensitive"`
		UnlessFrame   []string `json:"unless-frame-url"`
		ResourceType  []string `json:"resource-type,omitempty"`
	}
	type action struct {
		Type string `json:"type"`
	}
	var rules []struct {
		Trigger trigger `json:"trigger"`
		Action  action  `json:"action"`
	}
	if err := json.Unmarshal([]byte(encoded), &rules); err != nil {
		return "", err
	}
	app := []string{"^" + regexp.QuoteMeta(parentOrigin) + "/"}
	for i := range rules {
		rules[i].Trigger.UnlessFrame = app
	}
	for _, file := range []struct{ name, kind string }{{"index[.]html", "document"}, {"host[.]js", "script"}} {
		rules = append(rules, rules[0])
		exception := &rules[len(rules)-1]
		exception.Trigger = trigger{URLFilter: resourceHostFilter + file.name + "$", CaseSensitive: true, UnlessFrame: app, ResourceType: []string{file.kind}}
		exception.Action.Type = "ignore-previous-rules"
	}
	result, err := json.Marshal(rules)
	return string(result), err
}

func splitResourcePath(path string) (string, string) {
	for i := 1; i < len(path); i++ {
		if path[i] != '/' {
			continue
		}
		id := path[1:i]
		if len(id) < 26 {
			return "", ""
		}
		for _, c := range id {
			if c < 'A' || c > 'Z' {
				if c < '2' || c > '7' {
					return "", ""
				}
			}
		}
		return path[:i+1], path[i+1:]
	}
	return "", ""
}
