package snowflake

import (
	"encoding/json"
	"testing"
	"time"
)

func TestDecode(t *testing.T) {
	id := MustParse("175928847299117063")
	info := id.Decode()
	want := time.Date(2016, 4, 30, 11, 18, 25, 796_000_000, time.UTC)
	if !info.Timestamp.Equal(want) {
		t.Errorf("Timestamp = %v; want %v", info.Timestamp, want)
	}
	if info.WorkerID != 1 || info.ProcessID != 0 || info.Increment != 7 {
		t.Errorf("worker/process/increment = %d/%d/%d; want 1/0/7", info.WorkerID, info.ProcessID, info.Increment)
	}
}

func TestJSON(t *testing.T) {
	var v struct {
		A ID  `json:"a"`
		B ID  `json:"b"`
		C ID  `json:"c"`
		D *ID `json:"d"`
	}
	if err := json.Unmarshal([]byte(`{"a":"175928847299117063","b":175928847299117063,"c":null,"d":"1"}`), &v); err != nil {
		t.Fatal(err)
	}
	if v.A != v.B || v.A.String() != "175928847299117063" || v.C != 0 || *v.D != 1 {
		t.Fatalf("decoded %+v", v)
	}
	out, err := json.Marshal(map[string]ID{"x": v.A, "zero": 0})
	if err != nil {
		t.Fatal(err)
	}
	if got, want := string(out), `{"x":"175928847299117063","zero":null}`; got != want {
		t.Fatalf("Marshal = %s; want %s", got, want)
	}
	keyed, _ := json.Marshal(map[ID]int{v.A: 1})
	if got, want := string(keyed), `{"175928847299117063":1}`; got != want {
		t.Fatalf("map key Marshal = %s; want %s", got, want)
	}
}

func TestFromTime(t *testing.T) {
	ts := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	if got := FromTime(ts).Timestamp(); !got.Equal(ts) {
		t.Fatalf("FromTime(%v).Timestamp() = %v", ts, got)
	}
}
