package identity

import (
	"encoding/json"
	"fmt"
	"strconv"
)

const designTabs = 2

func (id *Identity) Mobile() bool { return id.host.Phone != nil }

func (b Build) mobileUserAgent() (string, error) {
	code, err := b.VersionCode()
	return fmt.Sprintf("Discord-Android/%d;RNA", code), err
}

func (id *Identity) startMobile(b Build) error {
	vendor, err := id.vendorID()
	if err != nil {
		return err
	}
	if id.userAgent, err = b.mobileUserAgent(); err != nil {
		return err
	}
	if id.clientLaunchID, err = newUUID(id.random); err != nil {
		return err
	}
	id.languages = id.host.PreferredLanguages
	id.launchSignature = strconv.FormatInt(id.now().UnixNano(), 10)
	id.super = id.mobileProps(vendor)
	return nil
}

func (id *Identity) vendorID() (string, error) {
	if id.state.DeviceVendorID != "" {
		return id.state.DeviceVendorID, nil
	}
	vendor, err := newUUID(id.random)
	if err != nil {
		return "", err
	}
	id.state.DeviceVendorID = vendor
	return vendor, saveState(id.statePath, id.state)
}

func (id *Identity) mobileProps(vendor string) props {
	p, phone := newProps(), id.host.Phone
	p.set("os", "Android")
	p.set("browser", "Discord Android")
	p.set("device", phone.Device)
	p.set("device_model_name", phone.Model)
	p.set("system_locale", id.languages[0])
	p.set("has_client_mods", false)
	p.set("client_version", id.build.HostVersion+" - rn")
	p.set("release_channel", id.build.ReleaseChannel)
	p.set("device_vendor_id", vendor)
	p.set("design_id", designTabs)
	p.set("browser_user_agent", "")
	p.set("browser_version", "")
	p.set("os_version", id.host.OSVersion)
	p.set("os_version_is_release", true)
	p.set("os_sdk_version", phone.SDK)
	p.set("client_build_number", id.build.ClientBuildNumber)
	p.set("client_event_source", nil)
	p.set("client_launch_id", id.clientLaunchID)
	p.set("install_source", phone.Installer)
	p.set("launch_signature", id.launchSignature)
	return p
}

func (id *Identity) mobileFastConnectLocked() (json.RawMessage, string) {
	p := id.super.clone()
	p.set("client_app_state", id.appStateLocked())
	p.set("is_fast_connect", true)
	p.set("gateway_connect_reasons", "NO_REASONS")
	return id.identifyLocked(&p)
}
