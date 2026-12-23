package app

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"testing"
	"time"
)

func TestGameJoinPrivateRoute(t *testing.T) {
	for _, route := range []string{
		"/applications-with-assets/", "/applications-with-assets?with_team_applications=true", "/applications/", "/%61pplications",
		"/guilds/42/applications/", "/guilds/42/applications?include_team=true",
		"/users/11/sessions/peer/activities/42/1", "/users/11/sessions/peer/activities/42/1?channel_id=101",
		"/users/11/%73essions/peer/activities/42/1", "/users/11/sessions/peer//activities/42/2",
	} {
		if _, err := (&DiscordService{}).Request(t.Context(), "GET", route, nil, nil); err == nil {
			t.Errorf("generic renderer request admitted %q", route)
		}
	}
	if privateGameRoute("/users/11/sessions/peer/activities/42/metadata") || privateGameRoute("/users/@me/activities/statistics/applications") {
		t.Fatal("ordinary game metadata was blocked")
	}
}

func joinSubscriber(t *testing.T, server *gameRPCServer) *gameRPCClient {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	client := &gameRPCClient{ctx: ctx, cancel: cancel, server: server, applicationID: 42, joinID: "approved", authenticated: true, token: "test", expires: time.Now().Add(time.Hour)}
	server.clients[client] = struct{}{}
	return client
}

func TestGameJoinDispatch(t *testing.T) {
	server := &gameRPCServer{core: &Core{}, clients: map[*gameRPCClient]struct{}{}}
	client := joinSubscriber(t, server)
	local, remote := net.Pipe()
	defer remote.Close()
	defer local.Close()
	client.conn = local
	if err := remote.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatal(err)
	}
	if server.reserveJoin(43, "approved") != nil || server.reserveJoin(42, "other") != nil {
		t.Fatal("destination crossed a game or approval boundary")
	}
	r := server.reserveJoin(42, "approved")
	if r == nil || server.reserveJoin(42, "approved") != nil {
		t.Fatal("expected exactly one reservation")
	}
	defer r.release()
	result := make(chan error, 1)
	go func() { result <- r.dispatch("synthetic-party") }()
	var header [8]byte
	if _, err := io.ReadFull(remote, header[:]); err != nil {
		t.Fatal(err)
	}
	length := binary.LittleEndian.Uint32(header[4:])
	if binary.LittleEndian.Uint32(header[:4]) != 1 || length > 256 {
		t.Fatal("expected an IPC FRAME")
	}
	body := make([]byte, length)
	if _, err := io.ReadFull(remote, body); err != nil {
		t.Fatal(err)
	}
	var frame struct {
		Cmd   string            `json:"cmd"`
		Event string            `json:"evt"`
		Data  map[string]string `json:"data"`
	}
	if err := <-result; err != nil || json.Unmarshal(body, &frame) != nil || frame.Cmd != "DISPATCH" || frame.Event != "ACTIVITY_JOIN" ||
		len(frame.Data) != 3 || frame.Data["secret"] != "synthetic-party" || frame.Data["applicationId"] != "42" || frame.Data["application_id"] != "42" {
		t.Fatal("incorrect application, event or private payload")
	}
	if r.dispatch("second") == nil || server.reserveJoin(42, "approved") != nil {
		t.Fatal("reused a completed approval")
	}
}

func TestGameJoinRejectsStaleDestinations(t *testing.T) {
	for _, change := range []string{"revoked", "expired", "reauth", "resubscribed", "ambiguous", "disconnected", "reset"} {
		t.Run(change, func(t *testing.T) {
			server := &gameRPCServer{core: &Core{}, clients: map[*gameRPCClient]struct{}{}}
			c := joinSubscriber(t, server)
			r := server.reserveJoin(42, "approved")
			if r == nil {
				t.Fatal("not reserved")
			}
			defer r.release()
			switch change {
			case "revoked":
				c.cancel()
			case "expired":
				c.expires = time.Now().Add(-time.Second)
			case "reauth":
				c.clearAuthenticationLocked()
			case "resubscribed":
				c.joinID = "other"
			case "ambiguous":
				joinSubscriber(t, server)
			case "disconnected":
				delete(server.clients, c)
			case "reset":
				server.generation++
			}
			if r.dispatch("synthetic-party") == nil {
				t.Fatal("dispatched to a stale or ambiguous subscriber")
			}
		})
	}
}
