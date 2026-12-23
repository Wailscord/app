package identity

import "github.com/Wailscord/app/internal/androidhost"

const playStore = "com.android.vending"

func DetectHost() (Host, error) {
	device, err := androidhost.ReadDevice()
	if err != nil {
		return Host{}, err
	}
	return Host{
		OSVersion: device.OSVersion, PreferredLanguages: device.Languages, Timezone: device.Timezone,
		Phone: &Phone{Device: device.Device, Model: device.Model, SDK: device.SDK, Installer: playStore},
	}, nil
}
