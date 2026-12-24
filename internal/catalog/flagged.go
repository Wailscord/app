package catalog

import (
	"context"
	_ "embed"
	"encoding/json"
	"strings"
)

const flagsURL = "https://raw.githubusercontent.com/Wailscord/app/HEAD/internal/catalog/flagged.json"

const (
	PotentiallyMalicious = "potentially-malicious"
	Malicious            = "malicious"
)

type Flag struct {
	Repo   string `json:"repo"`
	ID     string `json:"id,omitempty"`
	Level  string `json:"level"`
	Reason string `json:"reason"`
}

//go:embed flagged.json
var builtInFlags []byte

func parseFlags(data []byte) ([]Flag, error) {
	flags := []Flag{}
	err := json.Unmarshal(data, &flags)
	return flags, err
}

func (c *Catalog) loadFlags(ctx context.Context) error {
	data, err := c.read(ctx, c.flags, maxReleaseFile)
	if err != nil {
		return err
	}
	flags, err := parseFlags(data)
	if err != nil {
		return err
	}
	c.setFlags(flags)
	return nil
}

func (c *Catalog) setFlags(flags []Flag) {
	c.cache.Flags = flags
	c.known.Store(&flags)
}

func (c *Catalog) Flags() []Flag { return *c.known.Load() }

func (c *Catalog) severity(repo, id string) int {
	worst := 0
	for _, f := range c.cache.Flags {
		if !strings.EqualFold(f.Repo, repo) || f.ID != "" && f.ID != id {
			continue
		}
		if f.Level == Malicious {
			return 2
		}
		worst = 1
	}
	return worst
}
