package sdk

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// Version is a semantic version without build metadata.
type Version struct {
	Major, Minor, Patch int
	Pre                 string
}

// ParseVersion parses "1.2.3", "v1.2.3" or "1.2.3-beta.1".
func ParseVersion(s string) (Version, error) {
	s = strings.TrimPrefix(strings.TrimSpace(s), "v")
	s, _, _ = strings.Cut(s, "+")
	core, pre, _ := strings.Cut(s, "-")
	parts := strings.Split(core, ".")
	if len(parts) != 3 {
		return Version{}, fmt.Errorf("version %q is not major.minor.patch", s)
	}
	var n [3]int
	for i, p := range parts {
		v, err := strconv.Atoi(p)
		if err != nil || v < 0 {
			return Version{}, fmt.Errorf("version %q: bad number %q", s, p)
		}
		n[i] = v
	}
	return Version{Major: n[0], Minor: n[1], Patch: n[2], Pre: pre}, nil
}

func (v Version) String() string {
	s := fmt.Sprintf("%d.%d.%d", v.Major, v.Minor, v.Patch)
	if v.Pre != "" {
		s += "-" + v.Pre
	}
	return s
}

// Compare returns -1, 0 or +1. A pre-release sorts before its release.
func (v Version) Compare(o Version) int {
	if c := cmp.Compare(v.Major, o.Major); c != 0 {
		return c
	}
	if c := cmp.Compare(v.Minor, o.Minor); c != 0 {
		return c
	}
	if c := cmp.Compare(v.Patch, o.Patch); c != 0 {
		return c
	}
	switch {
	case v.Pre == o.Pre:
		return 0
	case v.Pre == "":
		return 1
	case o.Pre == "":
		return -1
	}
	return comparePre(v.Pre, o.Pre)
}

func comparePre(a, b string) int {
	as, bs := strings.Split(a, "."), strings.Split(b, ".")
	for i := range min(len(as), len(bs)) {
		an, aerr := strconv.Atoi(as[i])
		bn, berr := strconv.Atoi(bs[i])
		var c int
		switch {
		case aerr == nil && berr == nil:
			c = cmp.Compare(an, bn)
		case aerr == nil:
			c = -1
		case berr == nil:
			c = 1
		default:
			c = strings.Compare(as[i], bs[i])
		}
		if c != 0 {
			return c
		}
	}
	return cmp.Compare(len(as), len(bs))
}

// Constraint is a set of alternatives (joined by "||"), each a list of
// comparisons that must all hold.
type Constraint struct {
	raw  string
	alts [][]comparison
}

type comparison struct {
	op string
	v  Version
}

// ParseConstraint parses npm-style constraints. It accepts exact versions,
// comparison operators (=, >, >=, <, <=), caret (^1.2.3), tilde (~1.2.3),
// x-ranges (1.x, 1.2.*), "*" and "||" alternatives. An empty string matches anything.
func ParseConstraint(s string) (Constraint, error) {
	c := Constraint{raw: s}
	s = strings.TrimSpace(s)
	if s == "" {
		return c, nil
	}
	for alt := range strings.SplitSeq(s, "||") {
		var cs []comparison
		for f := range strings.FieldsSeq(alt) {
			parsed, err := parseTerm(f)
			if err != nil {
				return Constraint{}, err
			}
			cs = append(cs, parsed...)
		}
		if len(cs) == 0 {
			return Constraint{}, fmt.Errorf("empty alternative in %q", s)
		}
		c.alts = append(c.alts, cs)
	}
	return c, nil
}

func parseTerm(t string) ([]comparison, error) {
	op := ""
	for _, p := range []string{">=", "<=", ">", "<", "=", "^", "~"} {
		if rest, ok := strings.CutPrefix(t, p); ok {
			op, t = p, rest
			break
		}
	}
	core, _, _ := strings.Cut(t, "-")
	core, _, _ = strings.Cut(core, "+")
	parts := strings.Split(strings.TrimPrefix(core, "v"), ".")
	if len(parts) < 3 || slices.ContainsFunc(parts, wildcard) {
		if core != t || len(parts) > 3 {
			return nil, fmt.Errorf("invalid partial version %q", t)
		}
		return partialRange(op, parts)
	}
	v, err := ParseVersion(t)
	if err != nil {
		return nil, err
	}
	switch op {
	case "", "=":
		return []comparison{{"=", v}}, nil
	case "^":
		switch {
		case v.Major > 0:
			return between(v, Version{Major: v.Major + 1}), nil
		case v.Minor > 0:
			return between(v, Version{Minor: v.Minor + 1}), nil
		default:
			return between(v, Version{Patch: v.Patch + 1}), nil
		}
	case "~":
		return between(v, Version{Major: v.Major, Minor: v.Minor + 1}), nil
	default:
		return []comparison{{op, v}}, nil
	}
}

func wildcard(s string) bool { return s == "x" || s == "X" || s == "*" }

func partialRange(op string, parts []string) ([]comparison, error) {
	n := len(parts)
	if i := slices.IndexFunc(parts, wildcard); i >= 0 {
		if op != "" && op != "=" {
			return nil, fmt.Errorf("operator %q with wildcard %q", op, strings.Join(parts, "."))
		}
		for _, part := range parts[i:] {
			if !wildcard(part) {
				return nil, fmt.Errorf("invalid wildcard range %q", strings.Join(parts, "."))
			}
		}
		n = i
	}
	if n == 0 {
		return []comparison{{">=", Version{}}}, nil
	}
	var nums [2]int
	for i, part := range parts[:n] {
		v, err := strconv.Atoi(part)
		if err != nil || v < 0 {
			return nil, fmt.Errorf("bad constraint %q", strings.Join(parts, "."))
		}
		nums[i] = v
	}
	lo := Version{Major: nums[0], Minor: nums[1]}
	hi := Version{Major: lo.Major + 1}
	if n == 2 && (op != "^" || lo.Major == 0) {
		hi = Version{Major: lo.Major, Minor: lo.Minor + 1}
	}
	switch op {
	case ">=", "<":
		return []comparison{{op, lo}}, nil
	case ">":
		return []comparison{{">=", hi}}, nil
	case "<=":
		return []comparison{{"<", hi}}, nil
	default:
		return between(lo, hi), nil
	}
}

func between(lo, hi Version) []comparison {
	return []comparison{{">=", lo}, {"<", hi}}
}

// Match reports whether v satisfies the constraint.
func (c Constraint) Match(v Version) bool {
	if len(c.alts) == 0 {
		return true
	}
	for _, alt := range c.alts {
		matches := v.Pre == ""
		for _, term := range alt {
			if !term.holds(v) {
				matches = false
				break
			}
			if term.v.Pre != "" && term.v.Major == v.Major && term.v.Minor == v.Minor && term.v.Patch == v.Patch {
				matches = true
			}
		}
		if matches {
			return true
		}
	}
	return false
}

func (c comparison) holds(v Version) bool {
	r := v.Compare(c.v)
	switch c.op {
	case "=":
		return r == 0
	case ">":
		return r > 0
	case ">=":
		return r >= 0
	case "<":
		return r < 0
	case "<=":
		return r <= 0
	}
	return false
}

func (c Constraint) String() string { return c.raw }
