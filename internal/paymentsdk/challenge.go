package paymentsdk

import (
	_ "embed"
	"errors"
)

//go:embed challenge.js
var challengeScript []byte

func StartChallenge(provider, parentOrigin, parentDocumentOrigin string, allowed func() bool) (*Host, error) {
	var resources, scripts string
	switch provider {
	case "hcaptcha":
		resources = "https://hcaptcha.com https://*.hcaptcha.com"
		scripts = resources
	case "turnstile":
		resources = "https://challenges.cloudflare.com"
		scripts = resources
	case "recaptcha", "recaptcha_enterprise":
		resources = "https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/"
		if provider == "recaptcha" {
			resources += " https://recaptcha.net/recaptcha/ https://www.recaptcha.net/recaptcha/"
		}
		scripts = resources + " https://www.gstatic.com/recaptcha/"
	default:
		return nil, errors.New("unsupported verification provider")
	}
	policy := "default-src 'none'; script-src 'self' " + scripts + "; frame-src " + resources + "; connect-src " + resources +
		"; style-src 'unsafe-inline' " + scripts + "; img-src data: " + scripts + "; frame-ancestors " + parentDocumentOrigin +
		"; form-action 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'"
	return start(provider, parentOrigin, parentDocumentOrigin, allowed, challengeScript, policy)
}
