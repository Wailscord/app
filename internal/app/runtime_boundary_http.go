//go:build (!darwin && !linux) || android || server

package app

const (
	nativeWailsScheme  = false
	requiresDocumentID = true
)
