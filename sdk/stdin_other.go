//go:build !wasip1

package sdk

import (
	"io"
	"os"
)

func stdin() io.Reader { return os.Stdin }
