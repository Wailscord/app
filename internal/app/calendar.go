package app

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) SaveCalendarEvent(ctx context.Context, account snowflake.ID, sessionID, text, document string) (bool, error) {
	command, err := s.gameCommandWithTimeout(ctx, account, sessionID, document, 5*time.Minute)
	if err != nil {
		return false, err
	}
	defer command.cancel()
	app := s.c.app.Load()
	if app == nil {
		return false, errNoApp
	}
	return saveCalendarEvent(command.ctx, text, command.valid, func() (string, error) {
		return saveDialog(app, "discord-event.ics", "Save event")
	})
}

func saveCalendarEvent(ctx context.Context, text string, valid func() error, prompt func() (string, error)) (bool, error) {
	if len(text) > 64<<10 || !strings.HasPrefix(text, "BEGIN:VCALENDAR\r\n") || !strings.HasSuffix(text, "END:VCALENDAR") {
		return false, errors.New("invalid calendar event")
	}
	return saveFile(ctx, []byte(text), ".ics", valid, prompt)
}
