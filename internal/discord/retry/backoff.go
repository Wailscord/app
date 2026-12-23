package retry

import "time"

type Backoff struct {
	min, max time.Duration
	current  time.Duration
	fails    int
	rand     func() float64
}

func NewBackoff(initial, limit time.Duration, random func() float64) Backoff {
	return Backoff{min: initial, max: limit, current: initial, rand: random}
}

func (b *Backoff) Fail() time.Duration {
	b.fails++
	n := time.Duration(float64(2*b.current) * b.rand())
	b.current = min(b.current+n, b.max)
	return b.current
}

func (b *Backoff) Failures() int { return b.fails }

func (b *Backoff) Succeed() {
	b.fails = 0
	b.current = b.min
}
