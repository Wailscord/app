package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/draw"
	_ "image/jpeg"
	"image/png"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	_ "golang.org/x/image/webp"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/storage"
)

const (
	iconTimeout = 2 * time.Second
	iconMaxSize = 512
)

type mediaBuffer struct {
	bytes.Buffer
	header http.Header
	status int
}

func (b *mediaBuffer) Header() http.Header { return b.header }

func (b *mediaBuffer) WriteHeader(status int) {
	if b.status == 0 {
		b.status = status
	}
}

func (b *mediaBuffer) Write(p []byte) (int, error) {
	b.WriteHeader(http.StatusOK)
	return b.Buffer.Write(p)
}

func (c *Core) iconDir() string { return filepath.Join(c.opts.MediaCache, "notifications") }

func (c *Core) clearNotificationIcons() {
	if c.opts.MediaCache == "" {
		return
	}
	if err := os.RemoveAll(c.iconDir()); err != nil {
		c.log.Warn("clear notification icons", "err", err)
	}
}

func (c *Core) notificationIcon(address string) string {
	if c.opts.MediaCache == "" || !strings.HasPrefix(address, httpx.MediaPrefix) {
		return ""
	}
	key := sha256.Sum256([]byte(address))
	path := filepath.Join(c.iconDir(), hex.EncodeToString(key[:8])+".png")
	if runtime.GOOS == "darwin" {
		path = strings.TrimSuffix(path, ".png") + "-" + c.sess.REST().Nonce() + ".png"
	} else if _, err := os.Stat(path); err == nil {
		return path
	}
	ctx, cancel := context.WithTimeout(context.Background(), iconTimeout)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, address, http.NoBody)
	if err != nil {
		return ""
	}
	body := &mediaBuffer{header: http.Header{}}
	c.sess.HTTP().MediaHandler(c.opts.MediaCache).ServeHTTP(body, r)
	if body.status != http.StatusOK {
		return ""
	}
	icon, err := roundIcon(body.Bytes())
	if err == nil {
		err = storage.WriteAtomic(path, icon, 0o600)
	}
	if err != nil {
		c.log.Warn("notification icon", "err", err)
		return ""
	}
	return path
}

func roundIcon(raw []byte) ([]byte, error) {
	config, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	if config.Width > iconMaxSize || config.Height > iconMaxSize {
		return nil, image.ErrFormat
	}
	picture, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	bounds := picture.Bounds()
	out := image.NewNRGBA(image.Rect(0, 0, bounds.Dx(), bounds.Dy()))
	draw.Draw(out, out.Bounds(), picture, bounds.Min, draw.Src)
	radius := float64(min(bounds.Dx(), bounds.Dy())) / 2
	centerX, centerY := float64(bounds.Dx())/2, float64(bounds.Dy())/2
	for y := range bounds.Dy() {
		for x := range bounds.Dx() {
			edge := radius + 0.5 - math.Hypot(float64(x)+0.5-centerX, float64(y)+0.5-centerY)
			if edge < 1 {
				alpha := &out.Pix[out.PixOffset(x, y)+3]
				*alpha = uint8(float64(*alpha) * max(0, edge))
			}
		}
	}
	var encoded bytes.Buffer
	err = png.Encode(&encoded, out)
	return encoded.Bytes(), err
}
