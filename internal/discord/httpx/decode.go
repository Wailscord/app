package httpx

import (
	"bufio"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"fmt"
	"io"
	"strings"

	"github.com/andybalholm/brotli"
	http "github.com/bogdanfinn/fhttp"
	"github.com/klauspost/compress/zstd"
)

func decodeBody(resp *http.Response) error {
	enc := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Encoding")))
	if enc == "" || enc == "identity" {
		return nil
	}
	r, err := decoder(enc, resp.Body)
	if err != nil {
		return err
	}
	resp.Body = r
	resp.Header.Del("Content-Encoding")
	resp.Header.Del("Content-Length")
	resp.ContentLength = -1
	resp.Uncompressed = true
	return nil
}

type readCloser struct {
	io.Reader
	close func() error
}

func (r readCloser) Close() error { return r.close() }

func decoder(enc string, body io.ReadCloser) (io.ReadCloser, error) {
	switch enc {
	case "br":
		return readCloser{brotli.NewReader(body), body.Close}, nil
	case "gzip", "x-gzip":
		zr, err := gzip.NewReader(body)
		if err != nil {
			return nil, fmt.Errorf("httpx: gzip body: %w", err)
		}
		return readCloser{zr, func() error { zr.Close(); return body.Close() }}, nil
	case "zstd":
		zr, err := zstd.NewReader(body)
		if err != nil {
			return nil, fmt.Errorf("httpx: zstd body: %w", err)
		}
		return readCloser{zr, func() error { zr.Close(); return body.Close() }}, nil
	case "deflate":
		br := bufio.NewReader(body)
		head, err := br.Peek(2)
		if err == nil && (uint16(head[0])<<8|uint16(head[1]))%31 == 0 && head[0]&0x0f == 8 {
			zr, err := zlib.NewReader(br)
			if err != nil {
				return nil, fmt.Errorf("httpx: deflate body: %w", err)
			}
			return readCloser{zr, func() error { zr.Close(); return body.Close() }}, nil
		}
		fr := flate.NewReader(br)
		return readCloser{fr, func() error { fr.Close(); return body.Close() }}, nil
	default:
		return nil, fmt.Errorf("httpx: unsupported content encoding %q", enc)
	}
}
