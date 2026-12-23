//go:build windows || (linux && !android)

package app

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
)

func tint(icon []byte, pixel color.NRGBA) []byte {
	mask, err := png.Decode(bytes.NewReader(icon))
	if err != nil {
		return icon
	}
	bounds := mask.Bounds()
	tinted := image.NewNRGBA(bounds)
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			_, _, _, alpha := mask.At(x, y).RGBA()
			pixel.A = uint8(alpha >> 8)
			tinted.SetNRGBA(x, y, pixel)
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, tinted); err != nil {
		return icon
	}
	return out.Bytes()
}
