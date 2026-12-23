package httpx

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type APIError struct {
	Status  int
	Code    int
	Message string
	Errors  json.RawMessage

	RetryAfter time.Duration
	Global     bool
	Scope      string

	CaptchaKey           []string
	CaptchaSitekey       string
	CaptchaService       string
	CaptchaRqdata        string
	CaptchaRqtoken       string
	CaptchaSessionID     string
	ShouldServeInvisible bool
	UserFlow             string

	Cloudflare    bool
	CloudflareRay string

	Body []byte
}

func (e *APIError) Error() string {
	var b strings.Builder
	fmt.Fprintf(&b, "discord: %d %s", e.Status, http.StatusText(e.Status))
	if e.Code != 0 {
		fmt.Fprintf(&b, " (code %d)", e.Code)
	}
	if e.Message != "" {
		b.WriteString(": ")
		b.WriteString(e.Message)
	}
	if e.Cloudflare {
		b.WriteString(" [cloudflare")
		if e.CloudflareRay != "" {
			b.WriteString(" ray ")
			b.WriteString(e.CloudflareRay)
		}
		b.WriteByte(']')
	}
	if len(e.CaptchaKey) > 0 {
		fmt.Fprintf(&b, " [captcha %s %s]", e.CaptchaService, strings.Join(e.CaptchaKey, ","))
	}
	return b.String()
}

func (e *APIError) IsCaptcha() bool { return len(e.CaptchaKey) > 0 }

func (e *APIError) CaptchaBody() json.RawMessage {
	body, _ := json.Marshal(map[string]any{
		"captcha_key":            e.CaptchaKey,
		"captcha_sitekey":        e.CaptchaSitekey,
		"captcha_service":        e.CaptchaService,
		"captcha_rqdata":         e.CaptchaRqdata,
		"captcha_rqtoken":        e.CaptchaRqtoken,
		"captcha_session_id":     e.CaptchaSessionID,
		"should_serve_invisible": e.ShouldServeInvisible,
		"user_flow":              e.UserFlow,
	})
	return body
}

type apiErrorBody struct {
	Code                 int             `json:"code"`
	Message              json.RawMessage `json:"message"`
	Errors               json.RawMessage `json:"errors"`
	RetryAfter           *float64        `json:"retry_after"`
	Global               bool            `json:"global"`
	CaptchaKey           []string        `json:"captcha_key"`
	CaptchaSitekey       string          `json:"captcha_sitekey"`
	CaptchaService       string          `json:"captcha_service"`
	CaptchaRqdata        string          `json:"captcha_rqdata"`
	CaptchaRqtoken       string          `json:"captcha_rqtoken"`
	CaptchaSessionID     string          `json:"captcha_session_id"`
	ShouldServeInvisible bool            `json:"should_serve_invisible"`
	UserFlow             string          `json:"user_flow"`
}

var htmlTitle = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)

func newAPIError(status int, header http.Header, body []byte) *APIError {
	e := &APIError{Status: status, Body: body, CloudflareRay: header.Get("Cf-Ray"), Scope: header.Get("X-RateLimit-Scope")}
	e.RetryAfter = retryAfter(header, nil)
	trimmed := bytes.TrimSpace(body)
	ct := header.Get("Content-Type")
	if strings.HasPrefix(ct, "text/html") || bytes.HasPrefix(trimmed, []byte("<")) {
		e.Cloudflare = header.Get("Server") == "cloudflare" || header.Get("Cf-Mitigated") != "" ||
			bytes.Contains(trimmed, []byte("cloudflare")) || bytes.Contains(trimmed, []byte("cf-"))
		if m := htmlTitle.FindSubmatch(trimmed); m != nil {
			e.Message = strings.TrimSpace(html.UnescapeString(string(m[1])))
		}
		if status == http.StatusTooManyRequests {
			e.Global = true
		}
		return e
	}
	var b apiErrorBody
	if err := json.Unmarshal(trimmed, &b); err != nil {
		e.Message = strings.TrimSpace(string(trimmed))
		return e
	}
	e.Code = b.Code
	e.Message = decodeMessage(b.Message)
	e.Errors = b.Errors
	e.Global = b.Global || strings.EqualFold(header.Get("X-RateLimit-Global"), "true")
	e.RetryAfter = retryAfter(header, b.RetryAfter)
	e.CaptchaKey = b.CaptchaKey
	e.CaptchaSitekey = b.CaptchaSitekey
	e.CaptchaService = b.CaptchaService
	e.CaptchaRqdata = b.CaptchaRqdata
	e.CaptchaRqtoken = b.CaptchaRqtoken
	e.CaptchaSessionID = b.CaptchaSessionID
	e.ShouldServeInvisible = b.ShouldServeInvisible
	e.UserFlow = b.UserFlow
	return e
}

func decodeMessage(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var list []string
	if json.Unmarshal(raw, &list) == nil {
		return strings.Join(list, "; ")
	}
	return string(raw)
}

func retryAfter(header http.Header, body *float64) time.Duration {
	if v := header.Get("Retry-After"); v != "" {
		if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && n > 0 {
			return time.Duration(n) * time.Second
		}
	}
	if body != nil && *body > 0 {
		return time.Duration(*body * float64(time.Second))
	}
	return 0
}
