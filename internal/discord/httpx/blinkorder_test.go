package httpx

import (
	"bufio"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestBlinkOrderMatchesChrome(t *testing.T) {
	f, err := os.Open("testdata/chrome152_xhr_header_order.txt")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	n := 0
	for sc.Scan() {
		method, rest, _ := strings.Cut(sc.Text(), "|")
		ord, captured, _ := strings.Cut(rest, "|")
		author := strings.Split(ord, ",")
		if method == "POST" && !slices.ContainsFunc(author, func(s string) bool { return strings.EqualFold(s, "content-type") }) {
			author = append(author, "Content-Type")
		}
		got := lower(xhrHeaderMapOrder(author))
		var want []string
		for name := range strings.SplitSeq(captured, ",") {
			if slices.Contains(got, name) {
				want = append(want, name)
			}
		}
		if !slices.Equal(got, want) {
			t.Errorf("%s %v:\n got %v\nwant %v", method, author, got, want)
		}
		n++
	}
	if err := sc.Err(); err != nil {
		t.Fatal(err)
	}
	if n != 400 {
		t.Fatalf("read %d fixtures, want 400", n)
	}
}

func lower(in []string) []string {
	out := make([]string, len(in))
	for i, s := range in {
		out[i] = strings.ToLower(s)
	}
	return out
}
