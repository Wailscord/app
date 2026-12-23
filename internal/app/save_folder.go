package app

import (
	"context"
	"errors"
	"os"
	"slices"

	"github.com/Wailscord/app/internal/storage"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type SavedAttachments struct {
	Folder string `json:"folder"`
	Saved  int    `json:"saved"`
	Failed int    `json:"failed"`
}

type saveFolder struct {
	Folder string `json:"folder"`
}

type folderDownload struct {
	file   *storage.File
	choose func() (string, error)
	create func(folder, name string) (string, error)
	folder string
	chosen bool
}

func (d *folderDownload) prompt(name string) (string, error) {
	if d.folder != "" {
		dst, err := d.create(d.folder, name)
		if err == nil || d.chosen {
			return dst, err
		}
		d.folder = ""
	}
	folder, err := d.choose()
	if err != nil || folder == "" {
		return "", err
	}
	d.folder, d.chosen = folder, true
	if err := d.file.Save(saveFolder{folder}); err != nil {
		return "", err
	}
	return d.create(folder, name)
}

func (d *folderDownload) save(ids []snowflake.ID, one func(id snowflake.ID, prompt func(string) (string, error)) (bool, error)) (*SavedAttachments, error) {
	var result SavedAttachments
	var problems []error
	for _, id := range ids {
		var dst string
		ok, err := one(id, func(name string) (string, error) {
			var err error
			dst, err = d.prompt(name)
			return dst, err
		})
		if ok {
			result.Saved++
			continue
		}
		if err == nil {
			return nil, nil
		}
		if dst != "" {
			_ = finishDownload(dst, err)
			_ = os.Remove(dst)
		}
		problems = append(problems, err)
		if errors.Is(err, context.Canceled) {
			break
		}
	}
	if result.Saved == 0 {
		return nil, errors.Join(problems...)
	}
	result.Folder, result.Failed = folderName(d.folder), len(ids)-result.Saved
	return &result, nil
}

func (s *DiscordService) SaveAttachments(ctx context.Context, accountID, channelID, messageID snowflake.ID, attachmentIDs []snowflake.ID, ask bool) (*SavedAttachments, error) {
	if accountID == 0 || channelID == 0 || messageID == 0 || len(attachmentIDs) == 0 || slices.Contains(attachmentIDs, 0) {
		return nil, errors.New("invalid attachment identifiers")
	}
	app := s.c.app.Load()
	if app == nil {
		return nil, errors.New("folder dialog unavailable")
	}
	d := folderDownload{file: s.c.opts.SaveFolder, choose: func() (string, error) { return chooseFolder(app) }, create: createInFolder}
	if !ask {
		var last saveFolder
		if err := d.file.Load(&last); err != nil {
			return nil, err
		}
		d.folder = last.Folder
	}
	return d.save(attachmentIDs, func(id snowflake.ID, prompt func(string) (string, error)) (bool, error) {
		return s.c.sess.WithAttachment(ctx, accountID, channelID, messageID, id, func(ctx context.Context, a types.Attachment, check func() error) (bool, error) {
			return saveAttachment(ctx, a, check, prompt, s.c.sess.HTTP().FetchPublic)
		})
	})
}
