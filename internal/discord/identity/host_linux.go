//go:build linux && !android

package identity

import "os"

func systemLanguages() []string { return localeLanguages(os.Getenv) }
