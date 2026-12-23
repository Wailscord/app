package identity

import "github.com/Wailscord/app/internal/androidhost"

func DetectHost() (Host, error) {
	device, err := androidhost.ReadDevice()
	if err != nil {
		return Host{}, err
	}
	h := referenceMac
	h.PreferredLanguages, h.Timezone = device.Languages, device.Timezone
	return h, nil
}
