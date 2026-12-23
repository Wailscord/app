package identity

import (
	"fmt"
	"io"
)

var launchSignatureMask = [16]byte{
	0x00, 0x80, 0x10, 0x10, 0x08, 0x10, 0xb8, 0x00,
	0x60, 0x81, 0x00, 0x40, 0x01, 0x00, 0x08, 0x00,
}

func newUUID(r io.Reader) (string, error) {
	var b [16]byte
	if _, err := io.ReadFull(r, b[:]); err != nil {
		return "", fmt.Errorf("identity: read random bytes: %w", err)
	}
	return formatUUID(versionUUID(b)), nil
}

func newLaunchSignature(r io.Reader) (string, error) {
	var b [16]byte
	if _, err := io.ReadFull(r, b[:]); err != nil {
		return "", fmt.Errorf("identity: read random bytes: %w", err)
	}
	b = versionUUID(b)
	for i := range b {
		b[i] &^= launchSignatureMask[i]
	}
	return formatUUID(b), nil
}

func versionUUID(b [16]byte) [16]byte {
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return b
}

func formatUUID(b [16]byte) string {
	const hex = "0123456789abcdef"
	out := make([]byte, 0, 36)
	for i, c := range b {
		if i == 4 || i == 6 || i == 8 || i == 10 {
			out = append(out, '-')
		}
		out = append(out, hex[c>>4], hex[c&0x0f])
	}
	return string(out)
}
