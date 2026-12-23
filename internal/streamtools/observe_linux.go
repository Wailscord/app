//go:build linux && !android

package streamtools

import (
	"os"
	"path/filepath"
	"sync"
	"time"
)

const pollInterval = 10 * time.Second

func Observe(notify func(count int)) func() {
	count := running("/proc")
	notify(count)
	stop := make(chan struct{})
	var done sync.WaitGroup
	done.Go(func() {
		tick := time.NewTicker(pollInterval)
		defer tick.Stop()
		for {
			select {
			case <-stop:
				return
			case <-tick.C:
			}
			if next := running("/proc"); next != count {
				count = next
				notify(count)
			}
		}
	})
	return sync.OnceFunc(func() {
		close(stop)
		done.Wait()
	})
}

func running(proc string) int {
	names, _ := filepath.Glob(filepath.Join(proc, "[0-9]*", "comm"))
	count := 0
	for _, name := range names {
		if comm, err := os.ReadFile(name); err == nil && string(comm) == "obs\n" {
			count++
		}
	}
	return count
}
