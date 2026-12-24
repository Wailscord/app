//go:build windows || (linux && !android)

package app

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"strconv"

	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
)

var badgeColor = color.NRGBA{R: 0xda, G: 0x37, B: 0x3c, A: 0xff}

func badged(icon []byte, count int) []byte {
	if count == 0 {
		return icon
	}
	base, err := png.Decode(bytes.NewReader(icon))
	if err != nil {
		return icon
	}
	bounds := base.Bounds()
	out := image.NewNRGBA(bounds)
	draw.Draw(out, bounds, base, bounds.Min, draw.Src)
	size := bounds.Dx()
	if count < 0 {
		side := size / 2
		drawPill(out, image.Rect(bounds.Max.X-side, bounds.Max.Y-side, bounds.Max.X, bounds.Max.Y))
	} else {
		drawCount(out, count)
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, out); err != nil {
		return icon
	}
	return encoded.Bytes()
}

func drawCount(out *image.NRGBA, count int) {
	label := strconv.Itoa(count)
	if count > 9 {
		label = "9+"
	}
	face := basicfont.Face7x13
	text := image.NewNRGBA(image.Rect(0, 0, face.Advance*len(label), face.Ascent))
	drawer := font.Drawer{Dst: text, Src: image.White, Face: face, Dot: fixed.P(0, face.Ascent)}
	drawer.DrawString(label)

	bounds := out.Bounds()
	height := bounds.Dy() * 2 / 3
	textHeight := height * 2 / 3
	textWidth := textHeight * text.Bounds().Dx() / text.Bounds().Dy()
	width := min(max(height, textWidth+height/4), bounds.Dx())
	pill := image.Rect(bounds.Max.X-width, bounds.Max.Y-height, bounds.Max.X, bounds.Max.Y)
	drawPill(out, pill)
	left := pill.Min.X + (width-textWidth)/2
	top := pill.Min.Y + (height-textHeight)/2
	xdraw.CatmullRom.Scale(out, image.Rect(left, top, left+textWidth, top+textHeight), text, text.Bounds(), draw.Over, nil)
}

func drawPill(out *image.NRGBA, pill image.Rectangle) {
	fillPill(out, pill, color.NRGBA{R: 0xff, G: 0xff, B: 0xff, A: 0xff})
	fillPill(out, pill.Inset(max(out.Bounds().Dx()/20, 1)), badgeColor)
}

func fillPill(out *image.NRGBA, pill image.Rectangle, fill color.NRGBA) {
	radius := float64(pill.Dy()) / 2
	left, right := float64(pill.Min.X)+radius, float64(pill.Max.X)-radius
	middle := float64(pill.Min.Y) + radius
	for y := pill.Min.Y; y < pill.Max.Y; y++ {
		for x := pill.Min.X; x < pill.Max.X; x++ {
			px, py := float64(x)+0.5, float64(y)+0.5
			dx, dy := px-min(max(px, left), right), py-middle
			if dx*dx+dy*dy <= radius*radius {
				out.SetNRGBA(x, y, fill)
			}
		}
	}
}
