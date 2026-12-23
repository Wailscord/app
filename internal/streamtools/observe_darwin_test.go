//go:build darwin && !ios && cgo

package streamtools

import (
	"slices"
	"testing"

	"github.com/Wailscord/app/internal/streamtools/testdata/workspace"
)

func TestObserveInstances(t *testing.T) {
	for _, tc := range []struct {
		name    string
		initial int
		want    []int
	}{
		{"empty", 0, []int{0, 1, 2, 3, 4, 3, 2, 1, 0}},
		{"launch also in snapshot", 1, []int{1, 2, 3, 4, 3, 2, 1, 0}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := workspace.New(tc.initial != 0)
			var got []int
			stop := observe(w, func(count int) { got = append(got, count) })
			if !slices.Equal(got, []int{tc.initial}) {
				t.Errorf("synchronous counts = %v; want [%d]", got, tc.initial)
			}
			workspace.Events(w)
			stop()
			stop()
			workspace.Close(w)
			if !slices.Equal(got, tc.want) {
				t.Errorf("counts = %v; want %v", got, tc.want)
			}
		})
	}
}
