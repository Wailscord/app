package httpx

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	stdhttp "net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	MediaPrefix     = "/dmedia/"
	maxCachedBody   = 32 << 20
	defaultMediaTTL = 24 * time.Hour
)

var imagesExtHost = regexp.MustCompile(`^images-ext-[0-9]+\.discordapp\.net$`)
var stickerJSON = regexp.MustCompile(`^/stickers/[0-9]+\.json$`)
var gifAsset = regexp.MustCompile(`(?i)\.(gif|webp|avif|png|jpe?g|mp4|webm)$`)

func gifMediaHost(host string) bool {
	switch host {
	case "media.tenor.com", "media.tenor.co", "c.tenor.com", "static.klipy.com", "media.giphy.com", "i.giphy.com":
		return true
	}
	return false
}

func allowedMedia(host, p string) bool {
	switch {
	case host == "cdn.discordapp.com", host == "media.discordapp.net", imagesExtHost.MatchString(host):
		return true
	case host == "discord.com":
		return strings.HasPrefix(p, "/assets/") || stickerJSON.MatchString(p)
	case gifMediaHost(host):
		return gifAsset.MatchString(p) && !strings.ContainsAny(p, "\\\r\n")
	default:
		return false
	}
}

func mediaKind(p string) requestKind {
	if strings.HasPrefix(p, "soundboard-sounds/") {
		return kindAudio
	}
	if stickerJSON.MatchString("/" + p) {
		return kindXHR
	}
	switch strings.ToLower(path.Ext(p)) {
	case ".woff", ".woff2", ".ttf", ".otf":
		return kindFont
	case ".mp4", ".webm", ".mov", ".m4v":
		return kindVideo
	case ".mp3", ".ogg", ".oga", ".opus", ".wav", ".flac", ".m4a", ".aac":
		return kindAudio
	case ".css":
		return kindStyle
	default:
		return kindImage
	}
}

type mediaMeta struct {
	Status       int       `json:"status"`
	ContentType  string    `json:"content_type"`
	CacheControl string    `json:"cache_control,omitempty"`
	Expires      time.Time `json:"expires"`
}

type mediaHandler struct {
	c   *Client
	dir string
}

func (c *Client) MediaHandler(cacheDir string) stdhttp.Handler {
	return &mediaHandler{c: c, dir: cacheDir}
}

func (h *mediaHandler) ServeHTTP(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != stdhttp.MethodGet && r.Method != stdhttp.MethodHead {
		stdhttp.Error(w, "method not allowed", stdhttp.StatusMethodNotAllowed)
		return
	}
	rest, ok := strings.CutPrefix(r.URL.Path, MediaPrefix)
	host, p, found := strings.Cut(rest, "/")
	if !ok || !found || !allowedMedia(host, "/"+p) || strings.Contains(p, "..") {
		stdhttp.Error(w, "forbidden", stdhttp.StatusForbidden)
		return
	}
	target := &url.URL{Scheme: "https", Host: host, Path: "/" + p, RawQuery: r.URL.RawQuery}
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	kind := mediaKind(p)
	media := kind == kindVideo || kind == kindAudio
	var name string
	if !media && h.dir != "" {
		key := sha256.Sum256([]byte(target.String()))
		name = hex.EncodeToString(key[:])
		if h.serveCached(w, r, name) {
			return
		}
	}
	hd := h.header(kind)
	if rng := r.Header.Get("Range"); rng != "" {
		hd.Set("Range", rng)
		hd.Set("Accept-Encoding", "identity")
		name = ""
	} else if media && !h.c.id.Mobile() {
		hd.Set("Range", "bytes=0-")
	}
	resp, err := h.fetch(r.Context(), target, hd)
	if err == nil && kind == kindXHR {
		resp, err = h.followSticker(r.Context(), resp)
	}
	if err != nil {
		stdhttp.Error(w, "upstream error", stdhttp.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	h.respond(w, r, resp, name)
}

func (h *mediaHandler) fetch(ctx context.Context, target *url.URL, hd stdhttp.Header) (*stdhttp.Response, error) {
	if gifMediaHost(target.Host) {
		return h.c.fetchPlain(ctx, stdhttp.MethodGet, target, hd, nil)
	}
	return h.c.Fetch(ctx, stdhttp.MethodGet, target.String(), hd, nil)
}

func (h *mediaHandler) followSticker(ctx context.Context, resp *stdhttp.Response) (*stdhttp.Response, error) {
	if resp.StatusCode < 300 || resp.StatusCode > 399 {
		return resp, nil
	}
	resp.Body.Close()
	next, err := resp.Location()
	if err != nil {
		return nil, err
	}
	if next.Scheme != "https" || next.Host != "cdn.discordapp.com" || !stickerJSON.MatchString(next.Path) {
		return nil, errors.New("httpx: unexpected sticker redirect")
	}
	return h.c.FetchPublic(ctx, next)
}

func (h *mediaHandler) header(kind requestKind) stdhttp.Header {
	dest := map[requestKind]string{kindXHR: "empty", kindImage: "image", kindFont: "font", kindStyle: "style", kindVideo: "video", kindAudio: "audio"}[kind]
	hd := stdhttp.Header{}
	hd.Set("Sec-Fetch-Dest", dest)
	return hd
}

func (h *mediaHandler) respond(w stdhttp.ResponseWriter, r *stdhttp.Request, resp *stdhttp.Response, name string) {
	for _, k := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Cache-Control", "Last-Modified", "Etag"} {
		if v := resp.Header.Get(k); v != "" {
			w.Header().Set(k, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	if r.Method == stdhttp.MethodHead {
		return
	}
	cache := h.startCache(name, resp)
	var dst io.Writer = w
	if cache != nil {
		defer os.Remove(cache.file.Name())
		dst = io.MultiWriter(w, cache)
	}
	n, err := io.Copy(dst, resp.Body)
	if cache != nil {
		cache.finish(n, err == nil && (resp.ContentLength < 0 || n == resp.ContentLength))
	}
	if err != nil && r.Context().Err() == nil {
		slog.Warn("httpx: stream media", "err", err)
	}
}

func (h *mediaHandler) paths(name string) (body, meta string) {
	base := filepath.Join(h.dir, name[:2], name)
	return base + ".body", base + ".json"
}

func (h *mediaHandler) serveCached(w stdhttp.ResponseWriter, r *stdhttp.Request, name string) bool {
	bodyPath, metaPath := h.paths(name)
	data, err := os.ReadFile(metaPath)
	if err != nil {
		return false
	}
	var m mediaMeta
	if json.Unmarshal(data, &m) != nil || time.Now().After(m.Expires) {
		return false
	}
	f, err := os.Open(bodyPath)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return false
	}
	w.Header().Set("Content-Type", m.ContentType)
	if m.CacheControl != "" {
		w.Header().Set("Cache-Control", m.CacheControl)
	}
	stdhttp.ServeContent(w, r, "", st.ModTime(), f)
	return true
}

type mediaCacheWrite struct {
	file     *os.File
	bodyPath string
	metaPath string
	meta     mediaMeta
	size     int64
	err      error
}

func (h *mediaHandler) startCache(name string, resp *stdhttp.Response) *mediaCacheWrite {
	if name == "" || resp.StatusCode != stdhttp.StatusOK || resp.ContentLength > maxCachedBody {
		return nil
	}
	ttl, ok := freshness(resp.Header)
	if !ok {
		return nil
	}
	body, meta := h.paths(name)
	dir := filepath.Dir(body)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		slog.Warn("httpx: create media cache", "err", err)
		return nil
	}
	f, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		slog.Warn("httpx: open media cache", "err", err)
		return nil
	}
	return &mediaCacheWrite{
		file: f, bodyPath: body, metaPath: meta,
		meta: mediaMeta{
			Status: resp.StatusCode, ContentType: resp.Header.Get("Content-Type"),
			CacheControl: resp.Header.Get("Cache-Control"), Expires: time.Now().Add(ttl),
		},
	}
}

func (c *mediaCacheWrite) Write(p []byte) (int, error) {
	c.size += int64(len(p))
	if c.err == nil && c.size <= maxCachedBody {
		_, c.err = c.file.Write(p)
	}
	return len(p), nil
}

func (c *mediaCacheWrite) finish(n int64, complete bool) {
	if err := errors.Join(c.err, c.file.Close()); err != nil {
		slog.Warn("httpx: write media cache", "err", err)
		return
	}
	if !complete || n > maxCachedBody {
		return
	}
	meta, err := json.Marshal(c.meta)
	if err == nil {
		err = os.Rename(c.file.Name(), c.bodyPath)
	}
	if err == nil {
		err = writeFileAtomic(c.metaPath, meta)
	}
	if err != nil {
		slog.Warn("httpx: store media cache", "err", err)
	}
}

func freshness(hd stdhttp.Header) (time.Duration, bool) {
	cc := strings.ToLower(hd.Get("Cache-Control"))
	if strings.Contains(cc, "no-store") || strings.Contains(cc, "no-cache") {
		return 0, false
	}
	for d := range strings.SplitSeq(cc, ",") {
		if v, ok := strings.CutPrefix(strings.TrimSpace(d), "max-age="); ok {
			if n, err := strconv.Atoi(v); err == nil {
				return time.Duration(n) * time.Second, n > 0
			}
		}
	}
	if exp, err := stdhttp.ParseTime(hd.Get("Expires")); err == nil {
		ttl := time.Until(exp)
		return ttl, ttl > 0
	}
	return defaultMediaTTL, true
}

func writeFileAtomic(p string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(p), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), p); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	return nil
}
