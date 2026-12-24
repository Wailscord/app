package updates

import (
	"slices"
	"testing"
)

func TestModuleChangesNameTheRevision(t *testing.T) {
	pinned := map[string]Module{"core": {Version: 1, SHA256: "a"}}
	installed := Status{Pinned: Target{HostVersion: "0.0.427", Modules: pinned}, ModuleChanges: []string{"core"},
		Installed: &Installed{HostVersion: "0.0.427", Modules: map[string]int{"core": 2}}}
	published := installed
	published.Installed, published.ModulesOutdated = nil, true
	published.LatestModules = map[string]Module{"core": {Version: 2, SHA256: "b"}}
	if got, want := published.Changes(), installed.Changes(); !slices.Equal(got, want) || len(got) != 1 {
		t.Errorf("published revision = %v, installed revision = %v, want the same entry", got, want)
	}
	repacked := published
	repacked.LatestModules = map[string]Module{"core": {Version: 1, SHA256: "b"}}
	other := published
	other.LatestModules = map[string]Module{"core": {Version: 1, SHA256: "c"}}
	if got := repacked.Changes(); len(got) != 1 || slices.Equal(got, other.Changes()) || slices.Equal(got, published.Changes()) {
		t.Errorf("a repackaged module = %v, want an entry of its own", got)
	}
}
