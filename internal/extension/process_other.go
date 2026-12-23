//go:build !windows

package extension

import "os/exec"

func hideConsole(*exec.Cmd) {}
