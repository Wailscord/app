package app

import (
	"errors"
	"fmt"
	"os"
	"time"

	"golang.org/x/sys/unix"
)

func quarantineAttachment(f *os.File) error {
	value := fmt.Appendf(nil, "0081;%x;Wailscord;", time.Now().Unix())
	err := unix.Fsetxattr(int(f.Fd()), "com.apple.quarantine", value, 0)
	if errors.Is(err, unix.ENOTSUP) {
		return nil
	}
	return err
}
