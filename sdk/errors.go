package sdk

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/Wailscord/app/sdk/jsonrpc"
)

// Error codes of the protocol.
const (
	CodeUnknownMethod = -32601
	CodeInternal      = -32603
	CodePermission    = -32001
	CodeOffline       = -32002
	CodeNotRunning    = -32003
	CodeCancelled     = -32004
	// CodeAPI comes with an [APIError] as data.
	CodeAPI     = -32010
	CodeNetwork = -32011
)

var codes = map[int]error{
	CodeUnknownMethod: ErrUnknownMethod, CodePermission: ErrPermission, CodeOffline: ErrOffline,
	CodeNotRunning: ErrNotRunning, CodeCancelled: context.Canceled,
}

// EncodeError gives an error the form it has in the protocol.
func EncodeError(err error) *jsonrpc.Error {
	out := &jsonrpc.Error{Code: CodeInternal, Message: err.Error()}
	if api, ok := errors.AsType[*APIError](err); ok {
		data, merr := json.Marshal(api)
		if merr == nil {
			out.Code, out.Data = CodeAPI, data
		}
		return out
	}
	if _, ok := errors.AsType[*NetworkError](err); ok {
		out.Code = CodeNetwork
		return out
	}
	for code, known := range codes {
		if errors.Is(err, known) {
			out.Code = code
		}
	}
	return out
}

type remoteError struct {
	message string
	is      error
}

func (e *remoteError) Error() string { return e.message }
func (e *remoteError) Unwrap() error { return e.is }

// DecodeError restores an error that [EncodeError] encoded, so [errors.Is] and [errors.AsType] work across the protocol.
func DecodeError(e *jsonrpc.Error) error {
	switch e.Code {
	case CodeAPI:
		var api APIError
		if json.Unmarshal(e.Data, &api) == nil {
			return &api
		}
	case CodeNetwork:
		return &NetworkError{e.Message}
	}
	if known := codes[e.Code]; known != nil {
		return &remoteError{e.Message, known}
	}
	return errors.New(e.Message)
}
