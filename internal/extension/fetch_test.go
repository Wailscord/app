package extension

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/Wailscord/app/sdk"
)

func TestFetchIntoFile(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(r.Header.Get("Range")))
	}))
	defer server.Close()
	parent := t.TempDir()
	dir := filepath.Join(parent, "data")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	request := sdk.FetchRequest{URL: server.URL, Headers: map[string][]string{"Range": {"bytes=0-9"}}, File: "archive"}
	res, err := fetch(t.Context(), request, dir)
	if err != nil || res.Status != 200 || len(res.Body) != 0 {
		t.Fatalf("answer = %+v, %v", res, err)
	}
	if got, err := os.ReadFile(filepath.Join(dir, "archive")); err != nil || string(got) != "bytes=0-9" {
		t.Fatalf("file = %q, %v", got, err)
	}
	for _, name := range []string{"../outside", filepath.Join(parent, "outside")} {
		request.File = name
		if _, err := fetch(t.Context(), request, dir); err == nil {
			t.Errorf("wrote to %s", name)
		}
	}
	if _, err := os.Stat(filepath.Join(parent, "outside")); !os.IsNotExist(err) {
		t.Errorf("a file escaped the data folder: %v", err)
	}
}

func TestFailedFetchKeepsFile(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/missing":
			w.WriteHeader(http.StatusNotFound)
		case "/cut":
			w.Header().Set("Content-Length", "100")
		}
		_, _ = w.Write([]byte("new"))
	}))
	defer server.Close()
	dir := t.TempDir()
	path := filepath.Join(dir, "archive")
	if err := os.WriteFile(path, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		path, want string
		status     int
	}{{"/missing", "old", 404}, {"/cut", "old", 0}, {"/", "new", 200}} {
		res, err := fetch(t.Context(), sdk.FetchRequest{URL: server.URL + c.path, File: "archive"}, dir)
		if (err != nil) != (c.status == 0) || err == nil && res.Status != c.status {
			t.Errorf("%s: %+v, %v", c.path, res, err)
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != c.want {
			t.Errorf("%s: file = %q, %v", c.path, got, err)
		}
		if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
			t.Errorf("%s: files = %v, %v", c.path, files, err)
		}
	}
}
