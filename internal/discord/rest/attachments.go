package rest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

type Fetcher interface {
	Fetch(ctx context.Context, method, rawURL string, header http.Header, body io.Reader) (*http.Response, error)
}

type UploadFile struct {
	Filename            string `json:"filename"`
	FileSize            int64  `json:"file_size"`
	ID                  string `json:"id"`
	IsClip              bool   `json:"is_clip"`
	OriginalContentType string `json:"original_content_type,omitempty"`
}

type Upload struct {
	ID             json.RawMessage `json:"id"`
	UploadURL      string          `json:"upload_url"`
	UploadFilename string          `json:"upload_filename"`
}

var uploadCounter atomic.Uint64

func (c *Client) CreateUpload(ctx context.Context, channelID snowflake.ID, f UploadFile) (Upload, error) {
	return c.createUpload(ctx, channelID, f, call{retries: 12})
}

func (c *Client) createUpload(ctx context.Context, channelID snowflake.ID, f UploadFile, cl call) (Upload, error) {
	if f.ID == "" {
		f.ID = strconv.FormatUint(uploadCounter.Add(1), 10)
	}
	cl.body = struct {
		Files []UploadFile `json:"files"`
	}{[]UploadFile{f}}
	return c.requestUpload(ctx, channelID, cl)
}

func (c *Client) requestUpload(ctx context.Context, channelID snowflake.ID, cl call) (Upload, error) {
	cl.method, cl.path = http.MethodPost, Endpoints.MessageCreateAttachmentUpload(channelID.String())
	resp, err := c.send(ctx, cl)
	if err != nil {
		return Upload{}, err
	}
	var out struct {
		Attachments []Upload `json:"attachments"`
	}
	if err := json.Unmarshal(resp.Body, &out); err != nil {
		return Upload{}, fmt.Errorf("decode upload slot: %w", err)
	}
	if len(out.Attachments) != 1 {
		return Upload{}, fmt.Errorf("decode upload slot: expected one attachment, got %d", len(out.Attachments))
	}
	return out.Attachments[0], nil
}

type shareReceipt struct {
	ID          snowflake.ID `json:"id"`
	ChannelID   snowflake.ID `json:"channel_id"`
	Nonce       string       `json:"nonce"`
	Attachments []struct {
		ID       snowflake.ID `json:"id"`
		Filename string       `json:"filename"`
	} `json:"attachments"`
	Author struct {
		ID snowflake.ID `json:"id"`
	} `json:"author"`
}

func (r *shareReceipt) matches(raw json.RawMessage, account, channel snowflake.ID, nonce string, files int) bool {
	return json.Unmarshal(raw, r) == nil && r.ID != 0 && r.ChannelID == channel && r.Author.ID == account && r.Nonce == nonce && len(r.Attachments) == files
}

func (c *Client) PutUpload(ctx context.Context, uploadURL string, body io.Reader) error {
	f, ok := c.d.(Fetcher)
	if !ok {
		return ErrNoFetcher
	}
	h := http.Header{}
	h.Set("Content-Type", "application/octet-stream")
	resp, err := f.Fetch(ctx, http.MethodPut, uploadURL, h, body)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return fmt.Errorf("upload: status %d", resp.StatusCode)
	}
	return nil
}

func (c *Client) DeleteUpload(ctx context.Context, uploadedFilename string) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.MessageDeleteUpload(pathSegment(uploadedFilename))})
	return err
}

type MultipartFile struct {
	Filename    string
	ContentType string
	Data        []byte
}

func (c *Client) SendMessageMultipart(ctx context.Context, channelID snowflake.ID, p SendMessageParams, files []MultipartFile) (json.RawMessage, error) {
	payload := c.sendBody(&p)
	if payload.Attachments == nil {
		for i, f := range files {
			payload.Attachments = append(payload.Attachments, Attachment{ID: strconv.Itoa(i), Filename: f.Filename})
		}
	}
	pj, err := marshal(payload)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", `form-data; name="payload_json"`)
	part, err := w.CreatePart(h)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(pj); err != nil {
		return nil, err
	}
	quote := strings.NewReplacer(`\`, `\\`, `"`, `\"`)
	for i, f := range files {
		h := textproto.MIMEHeader{}
		h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="files[%d]"; filename="%s"`, i, quote.Replace(f.Filename)))
		ct := f.ContentType
		if ct == "" {
			ct = "application/octet-stream"
		}
		h.Set("Content-Type", ct)
		part, err := w.CreatePart(h)
		if err != nil {
			return nil, err
		}
		if _, err := part.Write(f.Data); err != nil {
			return nil, err
		}
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	return c.raw(ctx, call{
		method:      http.MethodPost,
		path:        Endpoints.Messages(channelID.String()),
		rawBody:     buf.Bytes(),
		contentType: w.FormDataContentType(),
		context:     Location(p.Location),
	})
}

var (
	_ Doer    = (*httpx.Client)(nil)
	_ Fetcher = (*httpx.Client)(nil)
)
