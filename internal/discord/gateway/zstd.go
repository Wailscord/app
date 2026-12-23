package gateway

import (
	"errors"
	"fmt"
	"io"

	"github.com/klauspost/compress/zstd"
)

const maxBlockOutput = 128 << 10

type inflater struct {
	in  messageReader
	dec *zstd.Decoder
	out []byte
}

func newInflater() (*inflater, error) {
	f := &inflater{}
	dec, err := zstd.NewReader(&f.in, zstd.WithDecoderConcurrency(1))
	if err != nil {
		return nil, err
	}
	f.dec = dec
	return f, nil
}

func (f *inflater) inflate(msg []byte) ([]byte, error) {
	f.in.b = msg
	f.out = f.out[:0]
	for len(f.in.b) > 0 {
		if cap(f.out)-len(f.out) <= maxBlockOutput {
			f.out = append(f.out[:cap(f.out)], make([]byte, 2*maxBlockOutput)...)[:len(f.out)]
		}
		n, err := f.dec.Read(f.out[len(f.out):cap(f.out)])
		f.out = f.out[:len(f.out)+n]
		if err != nil {
			if errors.Is(err, io.EOF) && len(f.in.b) == 0 {
				break
			}
			return nil, fmt.Errorf("zstd: %w", err)
		}
	}
	return f.out, nil
}

func (f *inflater) close() { f.dec.Close() }

type messageReader struct{ b []byte }

func (r *messageReader) Read(p []byte) (int, error) {
	if len(r.b) == 0 {
		return 0, io.EOF
	}
	n := copy(p, r.b)
	r.b = r.b[n:]
	return n, nil
}
