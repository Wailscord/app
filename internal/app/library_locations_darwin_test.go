//go:build darwin && !ios

package app

import (
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/games"
)

func TestLibraryLocationsRequireMainDocument(t *testing.T) {
	service := &AppService{c: &Core{}}
	for _, edit := range []*games.LocationEdit{nil, {Kind: "add"}, {Kind: "update", Label: "Archive"}, {Kind: "remove"}} {
		if result, err := service.LibraryLocations(t.Context(), 42, "session", "stale", edit); !errors.Is(err, errNoApp) || len(result.Folders) != 0 {
			t.Fatalf("edit %+v returned %+v, %v", edit, result, err)
		}
	}
}
