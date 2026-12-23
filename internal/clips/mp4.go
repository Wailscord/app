package clips

import "encoding/binary"

type boxes []byte

func (b *boxes) take(kind string) boxes {
	p := *b
	if len(p) < 8 || string(p[4:8]) != kind {
		return nil
	}
	n := int(binary.BigEndian.Uint32(p))
	if n < 8 || n > len(p) {
		return nil
	}
	*b = p[n:]
	return p[8:n]
}

func validMP4(data []byte, durationMS int) bool {
	file := boxes(data)
	brand := file.take("ftyp")
	movie := file.take("moov")
	media := file.take("mdat")
	if len(brand) < 12 || len(brand)%4 != 0 || string(brand[:4]) != "isom" || len(media) == 0 || len(file) != 0 {
		return false
	}
	movieScale, movieDuration := clipTime(movie.take("mvhd"))
	track := movie.take("trak")
	if movieDuration == 0 || (movieDuration*1000+movieScale/2)/movieScale > uint64(durationMS+1) ||
		(movieDuration*1000+movieScale/2)/movieScale < uint64(durationMS-1) || len(movie) != 0 || len(track.take("tkhd")) < 84 {
		return false
	}
	mdia := track.take("mdia")
	scale, duration := clipTime(mdia.take("mdhd"))
	handler := mdia.take("hdlr")
	info := mdia.take("minf")
	if len(track) != 0 || len(mdia) != 0 || duration == 0 || len(handler) < 24 || string(handler[8:12]) != "vide" || len(info.take("vmhd")) != 12 {
		return false
	}
	refs := info.take("dinf")
	ref := refs.take("dref")
	if len(refs) != 0 || len(ref) != 20 || binary.BigEndian.Uint32(ref[4:]) != 1 {
		return false
	}
	refs = ref[8:]
	self := refs.take("url ")
	if len(refs) != 0 || len(self) != 4 || binary.BigEndian.Uint32(self) != 1 {
		return false
	}
	table := info.take("stbl")
	if len(info) != 0 || !avcDescription(table.take("stsd")) {
		return false
	}
	timing := table.take("stts")
	chunks := table.take("stsc")
	sizes := table.take("stsz")
	offsets := table.take("stco")
	table.take("stss")
	if len(table) != 0 || len(sizes) < 16 || binary.BigEndian.Uint32(sizes[4:]) != 0 || !entries(sizes[4:], 4) || !entries(timing, 8) || !entries(chunks, 12) || !entries(offsets, 4) {
		return false
	}
	var samples, ticks uint64
	for t := timing[8:]; len(t) != 0; t = t[8:] {
		count := uint64(binary.BigEndian.Uint32(t))
		samples += count
		ticks += count * uint64(binary.BigEndian.Uint32(t[4:]))
		if count == 0 || samples > uint64((len(sizes)-12)/4) || ticks > 30*scale {
			return false
		}
	}
	if ticks == 0 || samples != uint64((len(sizes)-12)/4) {
		return false
	}
	return avcSamples(media, len(data)-len(media), sizes[12:], chunks[8:], offsets[8:])
}

func clipTime(header []byte) (scale, duration uint64) {
	if len(header) < 20 {
		return 0, 0
	}
	switch header[0] {
	case 0:
		scale, duration = uint64(binary.BigEndian.Uint32(header[12:])), uint64(binary.BigEndian.Uint32(header[16:]))
	case 1:
		if len(header) < 32 {
			return 0, 0
		}
		scale, duration = uint64(binary.BigEndian.Uint32(header[20:])), binary.BigEndian.Uint64(header[24:])
	}
	if duration > 30*scale {
		return 0, 0
	}
	return scale, duration
}

func entries(table []byte, width int) bool {
	return len(table) >= 8+width && (len(table)-8)%width == 0 && binary.BigEndian.Uint32(table[4:]) == uint32((len(table)-8)/width)
}

func avcDescription(desc boxes) bool {
	if len(desc) < 8 || binary.BigEndian.Uint32(desc[4:]) != 1 {
		return false
	}
	desc = desc[8:]
	video := desc.take("avc1")
	if len(desc) != 0 || len(video) < 78 || binary.BigEndian.Uint16(video[6:]) != 1 || binary.BigEndian.Uint16(video[24:]) == 0 || binary.BigEndian.Uint16(video[26:]) == 0 {
		return false
	}
	video = video[78:]
	config := video.take("avcC")
	video.take("pasp")
	video.take("colr")
	video.take("btrt")
	if len(video) != 0 || len(config) < 7 || config[0] != 1 || config[4]&3 != 3 {
		return false
	}
	config = config[5:]
	for _, kind := range []byte{7, 8} {
		if len(config) == 0 {
			return false
		}
		count := config[0]
		if kind == 7 {
			count &= 31
		}
		if count == 0 {
			return false
		}
		config = config[1:]
		for range count {
			if len(config) < 3 {
				return false
			}
			n := int(binary.BigEndian.Uint16(config))
			if n < 2 || n > len(config)-2 || config[2]&31 != kind {
				return false
			}
			config = config[2+n:]
		}
	}
	return true
}

func avcSamples(media []byte, pos int, sizes, chunks, offsets []byte) bool {
	var perChunk uint32
	first := true
	for i := uint32(1); len(offsets) != 0; i++ {
		if int(binary.BigEndian.Uint32(offsets)) != pos {
			return false
		}
		offsets = offsets[4:]
		if len(chunks) != 0 && binary.BigEndian.Uint32(chunks) == i {
			perChunk = binary.BigEndian.Uint32(chunks[4:])
			if binary.BigEndian.Uint32(chunks[8:]) != 1 {
				return false
			}
			chunks = chunks[12:]
		}
		if perChunk == 0 || perChunk > uint32(len(sizes)/4) {
			return false
		}
		for range perChunk {
			n := int(binary.BigEndian.Uint32(sizes))
			if n <= 0 || n > len(media) || !avcFrame(media[:n], first) {
				return false
			}
			first = false
			sizes, media, pos = sizes[4:], media[n:], pos+n
		}
	}
	return len(chunks) == 0 && len(sizes) == 0 && len(media) == 0
}

func avcFrame(data []byte, first bool) bool {
	picture := false
	for len(data) != 0 {
		if len(data) < 5 {
			return false
		}
		n := int(binary.BigEndian.Uint32(data))
		if n <= 0 || n > len(data)-4 || data[4]&128 != 0 {
			return false
		}
		switch data[4] & 31 {
		case 1, 5:
			if n < 2 || first && data[4]&31 != 5 {
				return false
			}
			picture = true
		case 6, 7, 8, 9, 10, 11, 12:
		default:
			return false
		}
		data = data[4+n:]
	}
	return picture
}
