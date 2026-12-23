package voice

import "encoding/binary"

func (t *transport) outboundLoss(packet []byte, ssrc uint32) (rate float64, sequence uint32, ok bool) {
	const header = 8
	end := len(packet) - 4
	if end < header+t.aead.Overhead() {
		return 0, 0, false
	}
	nonce := t.nonce[:t.aead.NonceSize()]
	copy(nonce, packet[end:])
	body := packet[header:end]
	plain, err := t.aead.Open(body[:0], nonce, body, packet[:header])
	if err != nil {
		return 0, 0, false
	}
	packet = packet[:header+len(plain)]

	be := binary.BigEndian
	for len(packet) > 0 {
		if len(packet) < 4 || packet[0]>>6 != 2 || packet[1] < 192 || packet[1] > 223 {
			return 0, 0, false
		}
		size := 4 * (int(be.Uint16(packet[2:])) + 1)
		if size < header || size > len(packet) {
			return 0, 0, false
		}
		report := packet[:size]
		packet = packet[size:]
		if report[0]&0x20 != 0 {
			padding := int(report[size-1])
			if len(packet) != 0 || padding == 0 || padding%4 != 0 || padding > size-header {
				return 0, 0, false
			}
			report = report[:size-padding]
		}

		offset := header
		switch report[1] {
		case 200:
			offset += 20
		case 201:
		default:
			continue
		}
		const blockSize = 24
		count := int(report[0] & 0x1f)
		if len(report) < offset+count*blockSize {
			return 0, 0, false
		}
		for i := 0; i < count && !ok; i++ {
			block := report[offset : offset+blockSize]
			if be.Uint32(block) == ssrc {
				rate = float64(block[4]) * 100 / 256
				sequence = be.Uint32(block[8:])
				ok = true
			}
			offset += blockSize
		}
	}
	return rate, sequence, ok
}
