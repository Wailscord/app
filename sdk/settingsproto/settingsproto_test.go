package settingsproto

import (
	"testing"

	"google.golang.org/protobuf/encoding/protojson"
)

func TestSoundboardTimestampSurvivesMuteEdit(t *testing.T) {
	saved, err := DecodePreloaded("ggEbChkJAgAAAAAAAAASDhUAAMhCKQEAAAAAAACA")
	if err != nil {
		t.Fatal(err)
	}
	data, err := protojson.Marshal(saved)
	if err != nil {
		t.Fatal(err)
	}
	var edited PreloadedUserSettings
	if err := protojson.Unmarshal(data, &edited); err != nil {
		t.Fatal(err)
	}
	level := edited.GetAudioContextSettings().GetUser()[2]
	if got := level.GetSoundboardMutedUntilMs(); got != 1<<63+1 {
		t.Fatalf("soundboard timestamp after JSON round trip = %d, want %d", got, uint64(1<<63+1))
	}
	level.Muted = true
	got, err := Encode(&edited)
	if err != nil {
		t.Fatal(err)
	}
	const want = "ggEdChsJAgAAAAAAAAASEAgBFQAAyEIpAQAAAAAAAIA="
	if got != want {
		t.Errorf("edited settings = %q, want %q", got, want)
	}
}
