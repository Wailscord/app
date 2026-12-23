package session

import (
	"encoding/json"
	"testing"
)

func TestSurveyEventProperties(t *testing.T) {
	score := 0
	for _, tc := range []struct {
		event SurveyEvent
		name  string
		want  string
	}{
		{SurveyEvent{Action: "shown", Score: &score, Text: "ignored"}, "sentiment_survey_shown", `{"survey_id":"1","response_id":"r"}`},
		{SurveyEvent{Action: "dismissed", Text: "a draft stays private"}, "sentiment_survey_actioned",
			`{"survey_id":"1","response_id":"r","action_type":"dismissed","has_text":false}`},
		{SurveyEvent{Action: "submitted", Score: &score, Text: "  "}, "sentiment_survey_actioned",
			`{"survey_id":"1","response_id":"r","action_type":"submitted","score":0,"has_text":false}`},
		{SurveyEvent{Action: "submitted", Score: &score, Text: " Too loud "}, "sentiment_survey_actioned",
			`{"survey_id":"1","response_id":"r","action_type":"submitted","score":0,"has_text":true,"free_text":"Too loud"}`},
	} {
		tc.event.SurveyID, tc.event.ResponseID = "1", "r"
		name, p, err := tc.event.event()
		if err != nil {
			t.Fatal(err)
		}
		got, err := json.Marshal(p)
		if err != nil || name != tc.name || string(got) != tc.want {
			t.Errorf("%s = %s %s, %v; want %s %s", tc.event.Action, name, got, err, tc.name, tc.want)
		}
	}
	if _, _, err := (SurveyEvent{Action: "other"}).event(); err == nil {
		t.Error("an unknown action was accepted")
	}
}

func TestSurveyNeedsSharedUsage(t *testing.T) {
	var s Session
	if s.UsageShared(1) {
		t.Error("a signed-out session shares usage data")
	}
	if err := s.TrackSurvey(1, SurveyEvent{Action: "shown"}); err == nil {
		t.Error("the event was accepted without a session")
	}
}
