package rest

import (
	"strconv"
	"sync"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type NonceGenerator struct {
	mu   sync.Mutex
	last int64
	seq  uint64
	now  func() time.Time
}

func (g *NonceGenerator) Next() snowflake.ID {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := time.Now
	if g.now != nil {
		now = g.now
	}
	for {
		ms := now().UnixMilli()
		if ms != g.last {
			g.last = ms
			g.seq = 0
		}
		if g.seq <= 4095 {
			id := snowflakeAt(ms) + snowflake.ID(g.seq)
			g.seq++
			return id
		}
		time.Sleep(time.Until(time.UnixMilli(ms + 1)))
	}
}

func (g *NonceGenerator) NextString() string { return strconv.FormatUint(uint64(g.Next()), 10) }

func InteractionNonce(t time.Time) string { return snowflakeAt(t.UnixMilli()).String() }

func snowflakeAt(ms int64) snowflake.ID {
	d := ms - snowflake.Epoch
	if d <= 0 {
		return 0
	}
	return snowflake.ID(uint64(d) << 22)
}
