package sdk

import (
	"io"
	"os"
	"syscall"
)

func stdin() io.Reader {
	if err := syscall.SetNonblock(0, true); err != nil {
		return os.Stdin
	}
	return os.NewFile(0, "stdin")
}
