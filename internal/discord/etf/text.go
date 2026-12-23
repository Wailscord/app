package etf

import "unicode/utf8"

const shortStringLimit = 16

func appendUTF8(dst, src []byte, start, n int) []byte {
	b := src[start : start+n]
	if n < shortStringLimit {
		if utf8.Valid(b) {
			return appendQuotedBytes(dst, b)
		}
		return appendUnits(dst, shortUTF8Units(src, start, n))
	}
	if len(b) >= 3 && b[0] == 0xef && b[1] == 0xbb && b[2] == 0xbf {
		b = b[3:]
	}
	if utf8.Valid(b) {
		return appendQuotedBytes(dst, b)
	}
	return appendQuotedRunes(dst, whatwgUTF8(b))
}

func shortUTF8Units(src []byte, start, n int) []uint16 {
	at := func(i int) int32 {
		if i < len(src) {
			return int32(src[i])
		}
		return 0
	}
	units := make([]uint16, 0, n)
	end := start + n
	for i := start; i < end; {
		e := at(i)
		i++
		switch {
		case e < 0x80:
			units = append(units, uint16(e))
		case e < 0xe0:
			units = append(units, uint16(((e&31)<<6)+(at(i)&63)))
			i++
		case e < 0xf0:
			units = append(units, uint16(((e&15)<<12)+((at(i)&63)<<6)+(at(i+1)&63)))
			i += 2
		default:
			r := ((e & 7) << 18) + ((at(i) & 63) << 12) + ((at(i+1) & 63) << 6) + (at(i+2) & 63)
			i += 3
			units = append(units, uint16(0xd800+((r-0x10000)>>10)), uint16(0xdc00+((r-0x10000)&1023)))
		}
	}
	return units
}

func whatwgUTF8(b []byte) []rune {
	out := make([]rune, 0, len(b))
	var cp rune
	needed, seen := 0, 0
	lower, upper := byte(0x80), byte(0xbf)
	for i := 0; i < len(b); i++ {
		c := b[i]
		if needed == 0 {
			switch {
			case c < 0x80:
				out = append(out, rune(c))
			case c >= 0xc2 && c <= 0xdf:
				needed, cp = 1, rune(c&0x1f)
			case c >= 0xe0 && c <= 0xef:
				if c == 0xe0 {
					lower = 0xa0
				} else if c == 0xed {
					upper = 0x9f
				}
				needed, cp = 2, rune(c&0xf)
			case c >= 0xf0 && c <= 0xf4:
				if c == 0xf0 {
					lower = 0x90
				} else if c == 0xf4 {
					upper = 0x8f
				}
				needed, cp = 3, rune(c&7)
			default:
				out = append(out, utf8.RuneError)
			}
			continue
		}
		if c < lower || c > upper {
			cp, needed, seen = 0, 0, 0
			lower, upper = 0x80, 0xbf
			out = append(out, utf8.RuneError)
			i--
			continue
		}
		lower, upper = 0x80, 0xbf
		cp = cp<<6 | rune(c&0x3f)
		seen++
		if seen == needed {
			out = append(out, cp)
			cp, needed, seen = 0, 0, 0
		}
	}
	if needed != 0 {
		out = append(out, utf8.RuneError)
	}
	return out
}

var windows1252 = [32]rune{
	0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
	0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
	0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
	0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
}

func appendLatin1(dst, b []byte) []byte {
	runes := make([]rune, len(b))
	for i, c := range b {
		runes[i] = rune(c)
		if len(b) >= shortStringLimit && c >= 0x80 && c <= 0x9f {
			runes[i] = windows1252[c-0x80]
		}
	}
	return appendQuotedRunes(dst, runes)
}

func appendQuotedBytes(dst, b []byte) []byte {
	dst = append(dst, '"')
	start := 0
	for i, c := range b {
		if c >= 0x20 && c != '"' && c != '\\' {
			continue
		}
		dst = append(dst, b[start:i]...)
		dst = appendEscape(dst, rune(c))
		start = i + 1
	}
	dst = append(dst, b[start:]...)
	return append(dst, '"')
}

func appendQuotedRunes(dst []byte, runes []rune) []byte {
	dst = append(dst, '"')
	for _, r := range runes {
		if r < 0x20 || r == '"' || r == '\\' {
			dst = appendEscape(dst, r)
			continue
		}
		dst = utf8.AppendRune(dst, r)
	}
	return append(dst, '"')
}

func appendUnits(dst []byte, units []uint16) []byte {
	dst = append(dst, '"')
	for i := 0; i < len(units); i++ {
		u := rune(units[i])
		switch {
		case u >= 0xd800 && u <= 0xdbff && i+1 < len(units) && units[i+1] >= 0xdc00 && units[i+1] <= 0xdfff:
			dst = utf8.AppendRune(dst, 0x10000+(u-0xd800)<<10+(rune(units[i+1])-0xdc00))
			i++
		case u >= 0xd800 && u <= 0xdfff, u < 0x20, u == '"', u == '\\':
			dst = appendEscape(dst, u)
		default:
			dst = utf8.AppendRune(dst, u)
		}
	}
	return append(dst, '"')
}
