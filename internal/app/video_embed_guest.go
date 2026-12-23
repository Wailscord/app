//go:build android || (darwin && !ios && cgo && !server)

package app

import (
	_ "embed"
	"errors"
	"net/url"
	"strings"

	"github.com/Wailscord/app/internal/paymentprivacy"
)

//go:embed video_embed_bootstrap.js
var videoEmbedBootstrap string

func videoEmbedRules(parentOrigin string) (string, error) {
	parent, err := url.Parse(parentOrigin)
	if err != nil {
		return "", errors.New("invalid video embed host")
	}
	child, err := paymentprivacy.ChildRuleList(parent.Hostname())
	if err != nil {
		return "", err
	}
	return `[{"trigger":{"url-filter":"^file:"},"action":{"type":"block"}},` + strings.TrimPrefix(child, "["), nil
}
