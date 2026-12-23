//go:build windows || (linux && !android)

package identity

func DetectHost() (Host, error) { return referenceHost(systemLanguages(), systemTimezone()), nil }
