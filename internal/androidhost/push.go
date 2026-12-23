package androidhost

type PushSettings struct {
	Enabled     bool `json:"enabled"`
	HideInvites bool `json:"hideInvites"`
	Silent      bool `json:"silent"`
}

func SetPushSettings(settings PushSettings) error { return call("pushSettings", settings, nil) }

func SetPushAccounts(current string, names map[string]string) error {
	return call("pushAccounts", map[string]any{"current": current, "names": names}, nil)
}

func AskNotificationsOnce() (bool, error) {
	var out struct {
		Allowed bool `json:"allowed"`
	}
	err := call("notificationsAllowed", map[string]bool{"ask": true, "once": true}, &out)
	return out.Allowed, err
}

func EndAction(request int) error { return call("endAction", map[string]int{"request": request}, nil) }
