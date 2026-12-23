package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *DiscordService) SaveReceipt(ctx context.Context, accountID, paymentID snowflake.ID, address json.RawMessage) (APIResponse, error) {
	if paymentID == 0 {
		return APIResponse{}, errors.New("invalid payment")
	}
	app := s.c.app.Load()
	if app == nil {
		return APIResponse{}, errors.New("save dialog unavailable")
	}
	if len(address) == 0 {
		address = json.RawMessage("null")
	}
	body, err := json.Marshal(map[string]any{"payment_id": paymentID.String(), "billing_address_override": address})
	if err != nil {
		return APIResponse{}, err
	}
	raw, check, err := s.c.sess.Receipt(ctx, accountID, body)
	if err != nil {
		return response(nil, err)
	}
	pdf, err := receiptPDF(raw)
	if err != nil {
		return response(nil, err)
	}
	if err := check(); err != nil {
		return APIResponse{}, err
	}
	dst, err := saveDialog(app, "receipt_"+paymentID.String()+".pdf", "Save receipt")
	if err != nil || dst == "" {
		return APIResponse{Status: 200, Body: json.RawMessage("false")}, err
	}
	if err := writeDownload(ctx, dst, int64(len(pdf)), io.NopCloser(bytes.NewReader(pdf)), check); err != nil {
		return APIResponse{}, err
	}
	return APIResponse{Status: 200, Body: json.RawMessage("true")}, nil
}

func receiptPDF(raw []byte) ([]byte, error) {
	text := bytes.Trim(bytes.Join(bytes.Fields(raw), nil), `"`)
	pdf := make([]byte, base64.StdEncoding.DecodedLen(len(text)))
	n, err := base64.StdEncoding.Decode(pdf, text)
	if err != nil || !bytes.HasPrefix(pdf[:n], []byte("%PDF-")) {
		return nil, errors.New("invalid receipt document")
	}
	return pdf[:n], nil
}
