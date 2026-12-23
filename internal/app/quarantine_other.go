//go:build !darwin

package app

import "os"

func quarantineAttachment(*os.File) error { return nil }
