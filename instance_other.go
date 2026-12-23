//go:build !linux || android

package main

func canShareInstance() bool { return true }
