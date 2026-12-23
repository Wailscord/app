//go:build darwin

package identity

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime"
	"syscall"
	"time"
)

func DetectHost() (Host, error) {
	product, err := syscall.Sysctl("kern.osproductversion")
	if err != nil {
		return Host{}, fmt.Errorf("identity: read kern.osproductversion: %w", err)
	}
	release, err := syscall.Sysctl("kern.osrelease")
	if err != nil {
		return Host{}, fmt.Errorf("identity: read kern.osrelease: %w", err)
	}
	langs, err := appleLanguages()
	if err != nil {
		return Host{}, err
	}
	arch := nativeArch()
	return Host{
		OSVersion:          normalizeOSVersion(product),
		KernelRelease:      release,
		Arch:               arch,
		AppArch:            arch,
		PreferredLanguages: langs,
		Timezone:           systemTimezone(),
	}, nil
}

func nativeArch() string {
	if v, err := syscall.SysctlUint32("hw.optional.arm64"); err == nil && v == 1 {
		return "arm64"
	}
	if runtime.GOARCH == "arm64" {
		return "arm64"
	}
	return "x64"
}

func appleLanguages() ([]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "/usr/bin/defaults", "read", "-g", "AppleLanguages").Output()
	if _, ok := errors.AsType[*exec.ExitError](err); ok {
		return []string{"en-US"}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("identity: read AppleLanguages: %w", err)
	}
	langs := parseDefaultsArray(string(out))
	if len(langs) == 0 {
		return []string{"en-US"}, nil
	}
	return langs, nil
}
