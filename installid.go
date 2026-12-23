package main

import (
	"log/slog"
	"path/filepath"
	"uuid"

	"github.com/Wailscord/app/internal/storage"
)

func installID(dataDir string, log *slog.Logger) string {
	var doc struct {
		InstallID string `json:"installId"`
	}
	f := storage.NewFile(filepath.Join(dataDir, "updater.json"))
	err := f.Update(&doc, func() error {
		if doc.InstallID == "" {
			doc.InstallID = uuid.NewV4().String()
		}
		return nil
	})
	if err != nil {
		log.Warn("persist install id", "err", err)
	}
	return doc.InstallID
}
