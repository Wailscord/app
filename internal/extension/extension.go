package extension

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/Wailscord/app/sdk"
)

type runner interface {
	start(ctx context.Context, h *Host) error
	stop(ctx context.Context) error
}

type callable interface {
	Call(ctx context.Context, method string, args json.RawMessage) (any, error)
}

type Status string

const (
	StatusDisabled    Status = "disabled"
	StatusStopped     Status = "stopped"
	StatusRunning     Status = "running"
	StatusFailed      Status = "failed"
	StatusBlocked     Status = "blocked"
	StatusUnsupported Status = "unsupported"
)

var (
	ErrUnknownExtension = errors.New("unknown extension")
	ErrUndeclared       = errors.New("service is not declared in the manifest's provides")
	ErrServiceTaken     = errors.New("service is provided by another extension")
	ErrUnsupported      = errors.New("extension does not work here")
)

type MissingDependenciesError struct {
	ID      string
	Missing []DependencyState
}

func (e *MissingDependenciesError) Error() string {
	s := "extension " + e.ID + " needs"
	for i, d := range e.Missing {
		if i > 0 {
			s += ","
		}
		s += " " + d.ID
		if d.Version != "" {
			s += " " + d.Version
		}
		if d.Reason != "" {
			s += " (" + d.Reason + ")"
		}
	}
	return s
}

type DependencyState struct {
	sdk.Dependency
	Installed      bool   `json:"installed"`
	Enabled        bool   `json:"enabled"`
	Running        bool   `json:"running"`
	VersionMatches bool   `json:"versionMatches"`
	Reason         string `json:"reason,omitempty"`
}

func (d DependencyState) Satisfied() bool { return d.Running && d.VersionMatches }

type Info struct {
	Manifest     sdk.Manifest      `json:"manifest"`
	Enabled      bool              `json:"enabled"`
	Status       Status            `json:"status"`
	Error        string            `json:"error,omitempty"`
	Dependencies []DependencyState `json:"dependencies"`
	Dependents   []string          `json:"dependents"`
	Settings     map[string]any    `json:"settings"`
	FrontendURL  string            `json:"frontendUrl,omitempty"`
	StyleURLs    []string          `json:"styleUrls,omitempty"`
	Repo         string            `json:"repo,omitempty"`
	Size         int64             `json:"size"`
}
