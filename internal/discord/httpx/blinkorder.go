//go:build !android

package httpx

import (
	"math/bits"
	"strings"
)

const (
	rapidSeed = 0xbdd89aa982704029
	rapidS0   = 0x2d358dccaa6c78a5
	rapidS1   = 0x8bb84b93962eacc9
	rapidS2   = 0x4b33a62ed433d4a3
)

func rapidMix(a, b uint64) uint64 {
	hi, lo := bits.Mul64(a, b)
	return hi ^ lo
}

func caseFoldingHash(name string) uint32 {
	data := make([]uint64, len(name))
	for i := range len(name) {
		c := name[i]
		if 'A' <= c && c <= 'Z' {
			c += 'a' - 'A'
		}
		data[i] = uint64(c)
	}
	length := uint64(2 * len(name))
	r32 := func(off uint64) uint64 { j := off / 2; return data[j] | data[j+1]<<16 }
	r64 := func(off uint64) uint64 {
		j := off / 2
		return data[j] | data[j+1]<<16 | data[j+2]<<32 | data[j+3]<<48
	}

	seed := uint64(rapidSeed)
	seed ^= rapidMix(seed^rapidS0, rapidS1) ^ length
	var a, b uint64
	switch {
	case length <= 16 && length >= 4:
		plast := length - 4
		a = r32(0)<<32 | r32(plast)
		delta := (length & 24) >> (length >> 3)
		b = r32(delta)<<32 | r32(plast-delta)
	case length <= 16 && length > 0:
		a = data[0]
	case length > 16:
		p := uint64(0)
		i := length
		if i > 48 {
			see1, see2 := seed, seed
			for {
				seed = rapidMix(r64(p)^rapidS0, r64(p+8)^seed)
				see1 = rapidMix(r64(p+16)^rapidS1, r64(p+24)^see1)
				see2 = rapidMix(r64(p+32)^rapidS2, r64(p+40)^see2)
				p += 48
				i -= 48
				if i < 48 {
					break
				}
			}
			seed ^= see1 ^ see2
		}
		if i > 16 {
			seed = rapidMix(r64(p)^rapidS2, r64(p+8)^seed^rapidS1)
			if i > 32 {
				seed = rapidMix(r64(p+16)^rapidS2, r64(p+24)^seed)
			}
		}
		a = r64(p + i - 16)
		b = r64(p + i - 8)
	}
	a ^= rapidS1
	b ^= seed
	hi, lo := bits.Mul64(a, b)
	h := uint32(rapidMix(lo^rapidS0^length, hi^rapidS1)) & (1<<24 - 1)
	if h == 0 {
		h = 0x80000000 >> 8
	}
	return h
}

type headerMap struct {
	slots []string
	count int
}

func (m *headerMap) place(slots []string, name string) bool {
	mask := uint32(len(slots) - 1)
	i := caseFoldingHash(name) & mask
	for probe := uint32(1); slots[i] != ""; probe++ {
		if strings.EqualFold(slots[i], name) {
			return false
		}
		i = (i + probe) & mask
	}
	slots[i] = name
	return true
}

func (m *headerMap) rehash(size int) {
	old := m.slots
	m.slots = make([]string, size)
	for _, n := range old {
		if n != "" {
			m.place(m.slots, n)
		}
	}
}

func (m *headerMap) insert(name string) {
	if m.slots == nil {
		m.rehash(8)
	}
	if !m.place(m.slots, name) {
		return
	}
	m.count++
	if m.count*2 >= len(m.slots) {
		m.rehash(len(m.slots) * 2)
	}
}

func (m *headerMap) names() []string {
	out := make([]string, 0, m.count)
	for _, n := range m.slots {
		if n != "" {
			out = append(out, n)
		}
	}
	return out
}

func blinkOrder(names ...[]string) []string {
	var m headerMap
	for _, group := range names {
		for _, n := range group {
			m.insert(n)
		}
	}
	return m.names()
}
