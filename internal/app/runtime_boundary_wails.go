//go:build (darwin || linux) && !android && !server

package app

import "runtime"

const nativeWailsScheme = true

const requiresDocumentID = runtime.GOOS == "linux"
