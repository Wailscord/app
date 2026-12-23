//go:build darwin && !ios && cgo

package paymentsdk

import (
	"net/http"
	"net/http/httptest"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestIsolationRulesInWebKit(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "webview")
	if out, err := exec.Command("clang", "-fobjc-arc", "-fblocks", "-framework", "AppKit", "-framework", "WebKit", "-o", bin, "testdata/webview.m").CombinedOutput(); err != nil {
		t.Fatalf("build web view: %v\n%s", err, out)
	}
	local := make(chan string, 8)
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		local <- r.URL.Path
	}))
	defer service.Close()
	probe := func(name string) string {
		return `Promise.allSettled([fetch("` + service.URL + `/` + name + `"),fetch("wails://localhost/` + name + `")]).then(()=>top.postMessage(0,"*"))`
	}
	nested := `<script>` + probe("from-nested") + `</script>`
	script := probe("from-frame") + `;const f=document.createElement("iframe");f.src="data:text/html,"+encodeURIComponent(` + "`" + strings.ReplaceAll(nested, "</script>", `<\/script>`) + "`" + `);document.body.append(f)`
	const parent = "wails://localhost"
	host, err := start("hcaptcha", parent, parent, func() bool { return true }, []byte(script), "default-src * wails: data: 'unsafe-inline'")
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	rules, err := IsolationRuleList(parent, host.URL)
	if err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(bin, host.URL, rules).CombinedOutput()
	if err != nil {
		t.Fatalf("the frame never loaded: %v\n%s", err, out)
	}
	if got := strings.TrimSpace(string(out)); got != "app /\napp /from-app" {
		t.Errorf("requests that reached the app:\n%s\nwant only the page's own", got)
	}
	select {
	case path := <-local:
		t.Errorf("%s reached a local service", path)
	default:
	}
}
