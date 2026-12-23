package extension

import (
	"context"
	"crypto/rand"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/tetratelabs/wazero"
	experimentalsys "github.com/tetratelabs/wazero/experimental/sys"
	"github.com/tetratelabs/wazero/experimental/sysfs"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"github.com/tetratelabs/wazero/sys"
)

const wasmDataDir = "/data"

type dataFS struct{ experimentalsys.FS }

func (dataFS) Symlink(string, string) experimentalsys.Errno { return experimentalsys.EPERM }

type wasmLauncher struct{ dir, path, cache string }

func (l wasmLauncher) launch(_ context.Context, h *Host) (*program, error) {
	code, err := os.ReadFile(filepath.Join(l.dir, filepath.FromSlash(l.path)))
	if err != nil {
		return nil, err
	}
	ctx, kill := context.WithCancel(context.Background())
	config := wazero.NewRuntimeConfig().WithCloseOnContextDone(true)
	var cache wazero.CompilationCache
	if l.cache != "" {
		if cache, err = wazero.NewCompilationCacheWithDir(l.cache); err != nil {
			h.log.Warn("open compilation cache", "err", err)
		} else {
			config = config.WithCompilationCache(cache)
		}
	}
	rt := wazero.NewRuntimeWithConfig(ctx, config)
	release := func() {
		err := rt.Close(context.Background())
		if cache != nil {
			err = errors.Join(err, cache.Close(context.Background()))
		}
		if err != nil {
			h.log.Warn("close WebAssembly runtime", "err", err)
		}
	}
	fail := func(err error) (*program, error) {
		kill()
		release()
		return nil, err
	}
	if _, err := wasi_snapshot_preview1.Instantiate(ctx, rt); err != nil {
		return fail(err)
	}
	module, err := rt.CompileModule(ctx, code)
	if err != nil {
		return fail(err)
	}
	input, stdin, err := os.Pipe()
	if err != nil {
		return fail(err)
	}
	stdout, output := io.Pipe()
	mc := wazero.NewModuleConfig().WithName("").WithArgs(h.ID()).
		WithStdin(input).WithStdout(output).WithStderr(logWriter{h}).
		WithSysNanosleep().WithSysNanotime().WithSysWalltime().WithRandSource(rand.Reader)
	if h.dataDir != "" {
		mc = mc.WithFSConfig(wazero.NewFSConfig().(sysfs.FSConfig).WithSysFSMount(dataFS{sysfs.DirFS(h.dataDir)}, wasmDataDir))
	}
	ended := make(chan error, 1)
	go func() {
		_, err := rt.InstantiateModule(ctx, module, mc)
		if exit, ok := errors.AsType[*sys.ExitError](err); ok && exit.ExitCode() == 0 {
			err = nil
		}
		output.Close()
		input.Close()
		release()
		ended <- err
	}()
	return &program{stdin: stdin, stdout: stdout, kill: kill, wait: func() error {
		err := <-ended
		kill()
		return err
	}}, nil
}
