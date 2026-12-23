package extension

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type processLauncher struct{ dir, path string }

func backendEnv() []string {
	keys := [...]string{"PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "LC_CTYPE", "TZ"}
	env := make([]string, 0, len(keys))
	for _, key := range keys {
		if v, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+v)
		}
	}
	return env
}

func (l processLauncher) launch(_ context.Context, h *Host) (*program, error) {
	path := filepath.Join(l.dir, filepath.FromSlash(l.path))
	if runtime.GOOS == "windows" && !strings.EqualFold(filepath.Ext(path), ".exe") {
		path += ".exe"
	}
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return nil, errors.New("this package has no program for this computer")
	}
	cmd := exec.Command(path)
	cmd.Dir = l.dir
	cmd.Env = backendEnv()
	cmd.Stderr = logWriter{h}
	cmd.WaitDelay = drainTimeout
	hideConsole(cmd)

	stdout, writer, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	cmd.Stdout = writer
	stdin, err := cmd.StdinPipe()
	if err == nil {
		err = cmd.Start()
	}
	writer.Close()
	if err != nil {
		stdout.Close()
		return nil, err
	}
	return &program{
		stdin: stdin, stdout: stdout, wait: cmd.Wait,
		kill: func() {
			if err := cmd.Process.Kill(); err != nil && !errors.Is(err, os.ErrProcessDone) {
				h.log.Warn("kill backend", "err", err)
			}
		},
	}, nil
}
