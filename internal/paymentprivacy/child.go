package paymentprivacy

import (
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"regexp"
	"strings"
)

func ChildRuleList(appHost string) (string, error) {
	if appHost == "" {
		return "", errors.New("payment child requires the app host")
	}
	filters := []string{
		"^wails:",
		"^http://",
		"^ws://",
		"^[^:]+://([^/@]+@)?localhost[.]?(:[0-9]+)?/",
		"^[^:]+://([^/@]+@)?[^/:]+[.]localhost[.]?(:[0-9]+)?/",
		"^[^:]+://([^/@]+@)?[^/:]+[.]local[.]?(:[0-9]+)?/",
		"^[^:]+://([^/@]+@)?[a-z0-9-]+[.]?(:[0-9]+)?/",
		"^[^:]+://([^/@]+@)?[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+(:[0-9]+)?/",
		"^[^:]+://([^/@]+@)?\\[",
	}
	if net.ParseIP(strings.Trim(appHost, "[]")) == nil {
		u, err := url.Parse("https://" + appHost)
		if err != nil || u.Hostname() != appHost || u.User != nil || u.Port() != "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
			return "", errors.New("payment child requires a valid app host")
		}
		filters = append(filters, "^[^:]+://([^/@]+@)?"+regexp.QuoteMeta(appHost)+"[.]?(:[0-9]+)?/")
	}
	type rule struct {
		Trigger struct {
			URLFilter string `json:"url-filter"`
		} `json:"trigger"`
		Action struct {
			Type string `json:"type"`
		} `json:"action"`
	}
	rules := make([]rule, len(filters))
	for i, filter := range filters {
		rules[i].Trigger.URLFilter = filter
		rules[i].Action.Type = "block"
	}
	encoded, err := json.Marshal(rules)
	return string(encoded), err
}
