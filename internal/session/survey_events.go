package session

import (
	"errors"
	"strings"

	"github.com/Wailscord/app/sdk/snowflake"
)

var errUsageOff = errors.New("sharing usage data is turned off")

type SurveyEvent struct {
	SurveyID   string `json:"surveyId"`
	ResponseID string `json:"responseId"`
	Action     string `json:"action"`
	Score      *int   `json:"score"`
	Text       string `json:"text"`
}

func (e SurveyEvent) event() (string, props, error) {
	p := props{{"survey_id", e.SurveyID}, {"response_id", e.ResponseID}}
	switch e.Action {
	case "shown":
		return "sentiment_survey_shown", p, nil
	case "dismissed", "submitted":
	default:
		return "", nil, errors.New("unknown survey action")
	}
	var score, text any
	if e.Score != nil {
		score = *e.Score
	}
	if answer := strings.TrimSpace(e.Text); e.Action == "submitted" && answer != "" {
		text = answer
	}
	return "sentiment_survey_actioned", append(p, prop{"action_type", e.Action}, prop{"score", score},
		prop{"has_text", text != nil}, prop{"free_text", text}), nil
}

func (s *Session) UsageShared(account snowflake.ID) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.activeAccount(account) && s.trackUsage != nil
}

func (s *Session) TrackSurvey(account snowflake.ID, e SurveyEvent) error {
	name, p, err := e.event()
	if err != nil {
		return err
	}
	s.mu.Lock()
	track := s.trackUsage
	active := s.activeAccount(account)
	s.mu.Unlock()
	if !active || track == nil {
		return errUsageOff
	}
	track(name, p)
	return nil
}
