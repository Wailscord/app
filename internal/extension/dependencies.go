package extension

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

func dependencyOrder(entries map[string]*entry) []string {
	ids := slices.Sorted(maps.Keys(entries))
	deps := make(map[string][]string, len(entries))
	for _, id := range ids {
		for _, d := range entries[id].m.Requires {
			if !d.Optional && entries[d.ID] != nil {
				deps[id] = append(deps[id], d.ID)
			}
		}
	}
	seen := make(map[string]bool, len(entries))
	var reaches func(string, string) bool
	reaches = func(id, target string) bool {
		if id == target {
			return true
		}
		if seen[id] {
			return false
		}
		seen[id] = true
		for _, dep := range deps[id] {
			if reaches(dep, target) {
				return true
			}
		}
		return false
	}
	for _, id := range ids {
		for _, d := range entries[id].m.Requires {
			if d.Optional && entries[d.ID] != nil {
				clear(seen)
				if !reaches(d.ID, id) {
					deps[id] = append(deps[id], d.ID)
				}
			}
		}
	}
	clear(seen)
	order := make([]string, 0, len(ids))
	var visit func(string)
	visit = func(id string) {
		if seen[id] {
			return
		}
		seen[id] = true
		for _, dep := range deps[id] {
			visit(dep)
		}
		order = append(order, id)
	}
	for _, id := range ids {
		visit(id)
	}
	return order
}

func (r *Registry) enablePlanLocked(id string, withDeps bool) (map[string]bool, error) {
	if r.entries[id] == nil {
		return nil, fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	}
	plan := map[string]bool{}
	var path []string
	var missing []DependencyState
	var visit func(string) error
	visit = func(current string) error {
		if done, seen := plan[current]; seen {
			if !done {
				cycle := path[slices.Index(path, current):]
				return fmt.Errorf("required dependency cycle: %s -> %s", strings.Join(cycle, " -> "), current)
			}
			return nil
		}
		plan[current] = false
		path = append(path, current)
		for _, d := range r.entries[current].m.Requires {
			if d.Optional {
				continue
			}
			st := r.dependencyStateLocked(d)
			if !st.Installed || !st.VersionMatches || (!st.Enabled && !withDeps && !plan[d.ID]) {
				missing = append(missing, st)
			}
			if st.Installed {
				if err := visit(d.ID); err != nil {
					return err
				}
			}
		}
		path = path[:len(path)-1]
		plan[current] = true
		return nil
	}
	if err := visit(id); err != nil {
		return nil, err
	}
	if len(missing) != 0 {
		return nil, &MissingDependenciesError{ID: id, Missing: missing}
	}
	return plan, nil
}
