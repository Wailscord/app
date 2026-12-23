package main

import (
	"bytes"
	"compress/gzip"
	"embed"
	"errors"
	"io"
	"io/fs"
	"path"
)

//go:embed all:frontend/dist
var embedded embed.FS

var assets = packedFS{embedded}

type packedFS struct{ fs.FS }

type unpackedFile struct {
	*bytes.Reader
	fs.FileInfo
}

func (f unpackedFile) Stat() (fs.FileInfo, error) { return f, nil }
func (f unpackedFile) Name() string {
	return path.Base(f.FileInfo.Name()[:len(f.FileInfo.Name())-len(".gz")])
}
func (f unpackedFile) Size() int64  { return f.Reader.Size() }
func (f unpackedFile) Close() error { return nil }

func (p packedFS) Open(name string) (fs.File, error) {
	f, err := p.FS.Open(name)
	if !errors.Is(err, fs.ErrNotExist) {
		return f, err
	}
	packed, missing := p.FS.Open(name + ".gz")
	if missing != nil {
		return nil, err
	}
	defer packed.Close()
	info, err := packed.Stat()
	if err != nil {
		return nil, err
	}
	z, err := gzip.NewReader(packed)
	if err != nil {
		return nil, err
	}
	data, err := io.ReadAll(z)
	if err != nil {
		return nil, err
	}
	return unpackedFile{bytes.NewReader(data), info}, nil
}
