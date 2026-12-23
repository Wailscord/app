package xdg

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

func Open(target string) error {
	cmd := exec.Command("xdg-open", target)
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

func SetSchemeHandler(scheme, entry string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return exec.CommandContext(ctx, "xdg-mime", "default", entry, "x-scheme-handler/"+scheme).Run()
}

func QuoteExec(program string) string {
	return `"` + strings.NewReplacer(`\`, `\\\\`, `"`, `\\"`, "`", "\\\\`", "$", `\\$`, "%", "%%").Replace(program) + `"`
}
