package gateway

import "testing"

func TestAuthTokenRotationChangesIdentifyPayloads(t *testing.T) {
	conn := New(Options{Token: "old-credential"})
	conn.SetAuthToken("new-credential")
	conn.mu.Lock()
	defer conn.mu.Unlock()
	for _, payload := range []struct {
		name string
		fast bool
	}{{"identify", false}, {"fast-connect", true}} {
		object := conn.identifyPayload()
		if payload.fast {
			object = conn.fastConnectPayload()
		}
		found := false
		for _, field := range object {
			if field.Key == "token" {
				found = true
				if field.Value != "new-credential" {
					t.Errorf("%s would authenticate with the revoked credential", payload.name)
				}
			}
		}
		if !found {
			t.Errorf("%s omitted its authorization", payload.name)
		}
	}
}
