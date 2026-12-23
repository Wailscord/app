package app

import (
	"encoding/json"
	"net/url"
	"slices"

	"github.com/Wailscord/app/sdk/snowflake"
)

type CertifiedName struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type CertifiedDevice struct {
	Type         string        `json:"type"`
	ID           string        `json:"id"`
	Vendor       CertifiedName `json:"vendor"`
	Model        CertifiedName `json:"model"`
	HardwareMute bool          `json:"hardware_mute"`
}

type CertifiedDevices struct {
	ApplicationID snowflake.ID      `json:"applicationId"`
	Devices       []CertifiedDevice `json:"devices"`
}

func (n CertifiedName) valid() bool {
	u, err := url.Parse(n.URL)
	return n.Name != "" && len(n.Name) <= 128 && len(n.URL) <= 512 && err == nil && (u.Scheme == "https" || n.URL == "")
}

func (client *gameRPCClient) certifyDevices(request gameRPCRequest, fail func(int, string) error) error {
	if client.transport == "websocket" {
		return fail(4006, "Not authenticated or invalid scope")
	}
	if client.applicationID == 0 {
		return fail(4002, "No application.")
	}
	var args struct {
		Devices []CertifiedDevice `json:"devices"`
	}
	kinds := []string{"audioinput", "audiooutput", "videoinput"}
	if json.Unmarshal(request.Args.raw, &args) != nil || args.Devices == nil || len(args.Devices) > 32 ||
		slices.ContainsFunc(args.Devices, func(d CertifiedDevice) bool {
			return !slices.Contains(kinds, d.Type) || d.ID == "" || len(d.ID) > 256 || !d.Vendor.valid() || !d.Model.valid()
		}) {
		return fail(4000, "Invalid devices")
	}
	client.server.core.emit("app:certified-devices", CertifiedDevices{ApplicationID: client.applicationID, Devices: args.Devices})
	return client.reply(request, nil, nil)
}
