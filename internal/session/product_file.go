package session

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/Wailscord/app/internal/discord/rest"
)

const productChunkSize = 1 << 20

var errProductFile = errors.New("could not upload product file")

type productFile struct {
	mu       sync.Mutex
	id       string
	actor    CreatorScope
	scope    requestScope
	name     string
	size     int64
	offset   int64
	writer   *io.PipeWriter
	stream   context.Context
	idle     *time.Timer
	cancel   context.CancelFunc
	finished chan error
}

func (s *Session) StartProductFile(ctx context.Context, actor CreatorScope, name, mime string, size int64) (string, error) {
	if size <= 0 || size > 1<<30 || name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\") ||
		strings.IndexFunc(name, unicode.IsControl) >= 0 || strings.IndexFunc(mime, unicode.IsControl) >= 0 {
		return "", errProductFile
	}
	scope, err := s.captureRequestScope()
	if err != nil || !s.creatorAllowed(scope, actor, false) {
		return "", errCreator
	}
	s.mu.Lock()
	lifetime := s.embeddedActivities.ctx
	s.mu.Unlock()
	if lifetime == nil {
		return "", errCreator
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(lifetime, cancel)
	defer stop()
	slot, err := s.rest.WithHeader("Authorization", scope.token).ProductUpload(ctx, actor.Guild, rest.UploadFile{
		Filename: name, FileSize: size, OriginalContentType: mime,
	})
	if err != nil || ctx.Err() != nil || !s.creatorAllowed(scope, actor, false) {
		return "", errProductFile
	}
	return s.streamProductFile(lifetime, scope, actor, slot, size, s.http.PutSignedFile)
}

type productPut func(context.Context, string, io.Reader, int64) error

func (s *Session) streamProductFile(lifetime context.Context, scope requestScope, actor CreatorScope, slot rest.Upload, size int64, put productPut) (string, error) {
	stream, cancel := context.WithTimeout(lifetime, time.Hour)
	reader, writer := io.Pipe()
	file := &productFile{id: rand.Text(), actor: actor, scope: scope, size: size, name: slot.UploadFilename,
		writer: writer, stream: stream, cancel: cancel, finished: make(chan error, 1)}
	file.idle = time.AfterFunc(time.Minute, cancel)
	s.mu.Lock()
	if s.productFile != nil {
		s.productFile.cancel()
	}
	s.productFile = file
	s.mu.Unlock()
	context.AfterFunc(stream, func() {
		file.idle.Stop()
		reader.CloseWithError(context.Canceled)
		s.mu.Lock()
		if s.productFile == file {
			s.productFile = nil
		}
		s.mu.Unlock()
	})
	go func() {
		err := put(stream, slot.UploadURL, reader, size)
		reader.CloseWithError(err)
		file.finished <- err
		if err != nil {
			cancel()
		}
	}()
	return file.id, nil
}

func (s *Session) WriteProductFile(ctx context.Context, id string, offset int64, encoded string) (string, error) {
	s.mu.Lock()
	file := s.productFile
	s.mu.Unlock()
	if file == nil || file.id != id || !file.mu.TryLock() {
		return "", errProductFile
	}
	defer file.mu.Unlock()
	if offset != file.offset || encoded == "" || len(encoded) > base64.StdEncoding.EncodedLen(productChunkSize) ||
		ctx.Err() != nil || file.stream.Err() != nil || !s.creatorAllowed(file.scope, file.actor, false) {
		file.cancel()
		return "", errProductFile
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) == 0 || len(data) > productChunkSize || offset+int64(len(data)) > file.size {
		file.cancel()
		return "", errProductFile
	}
	stop := context.AfterFunc(ctx, file.cancel)
	defer stop()
	if _, err := file.writer.Write(data); err != nil {
		file.cancel()
		return "", errProductFile
	}
	file.offset += int64(len(data))
	if file.offset < file.size {
		if !file.idle.Reset(time.Minute) {
			file.idle.Stop()
			return "", errProductFile
		}
		return "", nil
	}
	defer file.cancel()
	file.writer.Close()
	select {
	case <-file.stream.Done():
		return "", errProductFile
	case err := <-file.finished:
		if err != nil || ctx.Err() != nil || file.stream.Err() != nil || !s.creatorAllowed(file.scope, file.actor, false) {
			return "", errProductFile
		}
		return file.name, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (s *Session) CancelProductFile(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if file := s.productFile; file != nil && file.id == id {
		file.cancel()
	}
}
