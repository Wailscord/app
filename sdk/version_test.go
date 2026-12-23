package sdk

import "testing"

func TestConstraintMatch(t *testing.T) {
	tests := []struct {
		constraint, version string
		want                bool
	}{
		{"", "0.0.1", true},
		{"*", "9.9.9", true},
		{"1.2.3", "1.2.3", true},
		{"1.2.3", "1.2.4", false},
		{"^1", "1.9.9", true},
		{"^1", "2.0.0", false},
		{"^1", "2.0.0-beta.1", false},
		{"*", "1.3.0-beta", false},
		{"", "1.3.0-beta", true},
		{">=1.3.0-beta.1 <2", "1.3.0-beta.2", true},
		{">=1.3.0-beta.1 <2", "1.4.0-beta.1", false},
		{">=1.3.0-beta.1 <2", "1.4.0", true},
		{"^0.2", "0.3.0", false},
		{"^1.2", "1.4.0", true},
		{"~1.2", "1.3.0", false},
		{">=1 <2", "1.0.0", true},
		{">=1 <2", "2.0.0", false},
		{">1.2", "1.2.9", false},
		{"<=1.2", "1.2.9", true},
		{"1.2.3-x.1", "1.2.3-x.1", true},
		{"^1.2.0", "1.9.9", true},
		{"^1.2.0", "2.0.0", false},
		{"^1.2.0", "1.1.9", false},
		{"^0.2.0", "0.2.5", true},
		{"^0.2.0", "0.3.0", false},
		{"^0.0.3", "0.0.4", false},
		{"~1.2.0", "1.2.9", true},
		{"~1.2.0", "1.3.0", false},
		{">=1.0.0 <2.0.0", "1.5.0", true},
		{">=1.0.0 <2.0.0", "2.0.0", false},
		{"1.x", "1.7.0", true},
		{"1.x", "2.0.0", false},
		{"1.2.*", "1.2.7", true},
		{"<1.0.0 || >=3.0.0", "3.1.0", true},
		{"<1.0.0 || >=3.0.0", "2.0.0", false},
		{">=1.0.0", "1.0.0-beta", false},
	}
	for _, tt := range tests {
		t.Run(tt.constraint+"/"+tt.version, func(t *testing.T) {
			c, err := ParseConstraint(tt.constraint)
			if err != nil {
				t.Fatal(err)
			}
			v, err := ParseVersion(tt.version)
			if err != nil {
				t.Fatal(err)
			}
			if got := c.Match(v); got != tt.want {
				t.Errorf("ParseConstraint(%q).Match(%s) = %v; want %v", tt.constraint, tt.version, got, tt.want)
			}
		})
	}
}

func TestParseConstraintRejectsGarbage(t *testing.T) {
	for _, s := range []string{"^x", ">=1.x", "1.x.2", "1.2.3.4", "|| 1.0.0"} {
		if _, err := ParseConstraint(s); err == nil {
			t.Errorf("ParseConstraint(%q) succeeded; want error", s)
		}
	}
}
