package app

import (
	"encoding/json"
	"strings"

	"github.com/Wailscord/app/internal/androidhost"
)

func guestWrapper(frame string) string {
	return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><meta http-equiv=Content-Security-Policy ` +
		`content="default-src 'none'; frame-src ` + frame + `; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">` +
		`<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style><body>`
}

func guestScript(body string, args map[string]any) (string, error) {
	names := make([]string, 0, len(args))
	values := make([]string, 0, len(args))
	for name, value := range args {
		raw, err := json.Marshal(value)
		if err != nil {
			return "", err
		}
		names = append(names, name)
		values = append(values, string(raw))
	}
	return "((" + strings.Join(names, ",") + ")=>{" + body + "\n})(" + strings.Join(values, ",") + ")", nil
}

func openGuest(options androidhost.GuestOptions, bootstrap string, args map[string]any, receive func(string)) (*androidhost.Guest, error) {
	script, err := guestScript(bootstrap, args)
	if err != nil {
		return nil, err
	}
	return androidhost.OpenGuest(options, script, receive)
}
