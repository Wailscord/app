package app

import (
	"context"
	"errors"
	"regexp"

	"github.com/Wailscord/app/sdk/snowflake"
)

const recoveryLine = `\* [A-Za-z0-9]{4}-[A-Za-z0-9]{4}(?: \([^\p{Cc}]{1,80}\))?`

var recoveryFile = regexp.MustCompile(`\A(?:[^\p{Cc}]{1,1000}\r\n\r\n)?` + recoveryLine + `(?:\r\n` + recoveryLine + `)*\z`)

func (s *DiscordService) SaveBackupCodes(ctx context.Context, accountID snowflake.ID, text string) (bool, error) {
	app := s.c.app.Load()
	if app == nil {
		return false, errors.New("save dialog unavailable")
	}
	return s.c.sess.WithBackupCodes(ctx, accountID, func(check func() error) (bool, error) {
		return saveBackupCodes(ctx, text, check, func() (string, error) {
			return saveDialog(app, "discord_backup_codes.txt", "Download Backup Codes")
		})
	})
}

func saveBackupCodes(ctx context.Context, text string, check func() error, prompt func() (string, error)) (bool, error) {
	if len(text) > 8192 || !recoveryFile.MatchString(text) {
		return false, errors.New("invalid backup code file")
	}
	return saveFile(ctx, []byte(text), ".txt", check, prompt)
}
