package extension

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type fakeDiscord struct {
	offline
	t *testing.T
}

func (fakeDiscord) CurrentLogin() sdk.Login { return sdk.Login{AccountID: 9, Generation: 1} }

func (d fakeDiscord) Request(ctx context.Context, method, path string, _ url.Values, _ json.RawMessage) (json.RawMessage, error) {
	if path == "/fail" {
		return nil, &sdk.APIError{Status: 403, Code: 50001, Message: "Missing Access"}
	}
	if path == "/empty" {
		return json.RawMessage{}, nil
	}
	login, _ := sdk.LoginOf(ctx)
	return json.Marshal([]string{method, path, sdk.ReasonOf(ctx), login.AccountID.String()})
}

func (d fakeDiscord) UpdateUserSettings(ctx context.Context, _ json.RawMessage) error {
	version, err := CheckSettingsAccess(ctx)
	if err != nil || version == nil || *version != 7 {
		d.t.Errorf("guard = %v, %v", version, err)
	}
	return err
}

func (d fakeDiscord) State() sdk.State { return fakeState{} }

type fakeState struct{ emptyState }

func (fakeState) ChannelInfo(id snowflake.ID) (sdk.ChannelInfo, bool) {
	return sdk.ChannelInfo{ID: id, Name: "general", Type: types.ChannelGuildText}, true
}

func buildGuest(t *testing.T, dir string, wasm bool) *sdk.Backend {
	t.Helper()
	b, file := &sdk.Backend{Native: "guest"}, "guest"
	if runtime.GOOS == "windows" {
		file = "guest.exe"
	}
	cmd := exec.Command("go", "build", "-o")
	if wasm {
		b, file = &sdk.Backend{WASM: "guest.wasm"}, "guest.wasm"
		cmd.Env = append(os.Environ(), "GOOS=wasip1", "GOARCH=wasm")
	}
	cmd.Args = append(cmd.Args, filepath.Join(dir, file), "./testdata/guest")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("build guest: %v\n%s", err, out)
	}
	return b
}

func guestManifest(version string) sdk.Manifest {
	return sdk.Manifest{API: 1, ID: "guest", Name: "Guest", Version: version, Platforms: []sdk.Platform{sdk.PlatformOf(runtime.GOOS)},
		Provides:    []string{"guest.echo"},
		Permissions: []sdk.Permission{sdk.PermEvents, sdk.PermDiscordRead, sdk.PermDiscordWrite, sdk.PermStorage},
		Settings:    []sdk.Setting{{Key: "fail", Label: "Fail", Type: sdk.SettingBool, Default: false}},
		Tools:       []sdk.Tool{{Name: "echo", Title: "Echo", Description: "Returns the call.", Class: sdk.ToolRead}}}
}

func writeManifest(t *testing.T, dir string, m sdk.Manifest) {
	t.Helper()
	b, err := json.Marshal(m)
	if err == nil {
		err = os.WriteFile(filepath.Join(dir, manifestFile), b, 0o600)
	}
	if err != nil {
		t.Fatal(err)
	}
}

type emitted struct {
	id, event string
	payload   any
}

func diskRegistry(t *testing.T) (*Registry, chan emitted) {
	t.Helper()
	root := t.TempDir()
	events := make(chan emitted, 100)
	r, err := NewRegistry(Options{Dir: filepath.Join(root, "extensions"), DataDir: filepath.Join(root, "data"), CacheDir: filepath.Join(root, "cache"),
		Bus: &bus.Bus{}, Config: storage.NewFile(filepath.Join(root, "extensions.json")), Discord: fakeDiscord{t: t},
		Emit: func(id, event string, payload any) { events <- emitted{id, event, payload} }})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { r.StopAll(context.Background()) })
	return r, events
}

func waitFor(t *testing.T, events <-chan emitted, event string) string {
	t.Helper()
	for {
		select {
		case e := <-events:
			if e.event == event {
				b, err := json.Marshal(e.payload)
				if err != nil {
					t.Fatal(err)
				}
				return string(b)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("no %s event", event)
		}
	}
}

func TestBackends(t *testing.T) {
	for _, wasm := range []bool{true, false} {
		t.Run(map[bool]string{true: "wasm", false: "native"}[wasm], func(t *testing.T) {
			r, events := diskRegistry(t)
			dir := filepath.Join(r.opts.Dir, "guest")
			if err := os.MkdirAll(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			m := guestManifest("1.0.0")
			m.Backend = buildGuest(t, dir, wasm)
			writeManifest(t, dir, m)
			if errs := r.Load(); len(errs) > 0 {
				t.Fatal(errs)
			}
			testBackend(t, r, events)
			if !wasm {
				return
			}
			if err := r.Restart(t.Context(), "guest"); err != nil {
				t.Fatal(err)
			}
			if out, err := r.Call(t.Context(), "guest", "escape", nil); err != nil || string(out.(json.RawMessage)) != "false" {
				t.Errorf("a sandboxed backend made a link out of its folder: %v, %v", out, err)
			}
		})
	}
}

func testBackend(t *testing.T, r *Registry, events chan emitted) {
	user := ext("user", "1.0.0")
	user.m.Permissions = []sdk.Permission{sdk.PermServices, sdk.PermTools}
	var host *Host
	toolChanges := 0
	user.startFn = func(h *Host) error {
		host = h
		h.WatchTools(func() { toolChanges++ })
		return nil
	}
	if err := r.add(user.m, "", user); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"user", "guest"} {
		if err := r.Enable(t.Context(), id, false); err != nil {
			t.Fatal(err)
		}
	}
	call := func(method, args, want string) {
		t.Helper()
		out, err := r.Call(t.Context(), "guest", method, json.RawMessage(args))
		raw, _ := out.(json.RawMessage)
		if got := string(raw); err != nil || got != want {
			t.Errorf("%s = %s, %v, want %s", method, got, err, want)
		}
	}
	call("request", `{"method":"PATCH","path":"/x"}`, `["PATCH","/x","because","9"]`)
	call("request", `{"path":"/fail"}`, `50001`)
	call("request", `{"method":"PUT","path":"/empty"}`, `null`)
	call("settings", `null`, `true`)
	call("channel", `null`, `["general",true]`)
	call("store", `{"a":"<@1>&"}`, `{"a":"<@1>&"}`)
	if _, err := r.Call(t.Context(), "guest", "fetch", nil); !errors.Is(err, sdk.ErrPermission) {
		t.Errorf("fetch without permission: %v", err)
	}
	if _, err := r.Call(t.Context(), "guest", "missing", nil); !errors.Is(err, sdk.ErrUnknownMethod) {
		t.Errorf("missing method: %v", err)
	}

	ctx := sdk.WithLogin(t.Context(), sdk.Login{AccountID: 4})
	out, err := host.CallTool(ctx, "guest", sdk.ToolCall{Name: "echo", Arguments: json.RawMessage(`{"a":1}`), Login: &sdk.Login{AccountID: 4},
		Targets: []sdk.ToolTarget{{Kind: sdk.EntityChannel, IDs: []snowflake.ID{7}, DM: true}}})
	if err != nil || string(out.(json.RawMessage)) != `["echo",{"a":1},[{"kind":"channel","ids":["7"],"dm":true}],"4"]` {
		t.Errorf("tool = %s, %v", out, err)
	}
	if out, err := host.CallService(t.Context(), "guest.echo", "say", json.RawMessage(`"hi"`)); err != nil || string(out.(json.RawMessage)) != `["say","hi"]` {
		t.Errorf("service = %s, %v", out, err)
	}

	r.opts.Bus.Publish("discord.dispatch.MESSAGE_CREATE", sdk.Dispatch{Type: "MESSAGE_CREATE", Data: json.RawMessage(`{}`)})
	if got := waitFor(t, events, "seen"); got != `"MESSAGE_CREATE"` {
		t.Errorf("event = %s", got)
	}
	if err := r.SetSetting("guest", "fail", true); err != nil {
		t.Fatal(err)
	}
	if got := waitFor(t, events, "setting"); got != `["fail",true,true]` {
		t.Errorf("setting = %s", got)
	}

	sleep, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	if _, err := r.Call(sleep, "guest", "sleep", nil); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("sleep = %v", err)
	}
	waitFor(t, events, "cancelled")

	if err := r.Restart(t.Context(), "guest"); err == nil || !strings.Contains(err.Error(), "bad configuration") {
		t.Errorf("start error = %v", err)
	}
	if stored, err := storedValue(r, "guest", "stopping"); err != nil || stored != "true" {
		t.Errorf("the stop handler stored %q, %v", stored, err)
	}
	if b, err := os.ReadFile(filepath.Join(r.opts.DataDir, "guest", "stopped")); err != nil || string(b) != "guest" {
		t.Errorf("stop handler wrote %q, %v", b, err)
	}
	if err := r.SetSetting("guest", "fail", false); err != nil {
		t.Fatal(err)
	}
	if err := r.Restart(t.Context(), "guest"); err != nil {
		t.Fatal(err)
	}
	if toolChanges != 3 {
		t.Errorf("tools changed %d times, want 3", toolChanges)
	}
	if _, err := r.Call(t.Context(), "guest", "exit", nil); err == nil {
		t.Error("call survived the exit")
	}
	deadline := time.Now().Add(5 * time.Second)
	for r.status("guest") != StatusFailed && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if info, _ := r.Get("guest"); info.Status != StatusFailed || !strings.Contains(info.Error, "backend exited") {
		t.Errorf("after exit: %s %q", info.Status, info.Error)
	}
}

func storedValue(r *Registry, id, key string) (string, error) {
	kv := &KV{file: storage.NewFile(filepath.Join(r.opts.DataDir, id, "storage.json"))}
	raw, err := kv.Get(key)
	return string(raw), err
}

func pack(t *testing.T, files map[string]string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "package.zip")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	z := zip.NewWriter(f)
	for name, content := range files {
		w, err := z.Create(name)
		if err == nil {
			_, err = w.Write([]byte(content))
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func uiPackage(t *testing.T, change func(*sdk.Manifest), files map[string]string) string {
	m := sdk.Manifest{API: 1, ID: "ui", Name: "UI", Version: "1.0.0", Frontend: "ui.mjs", Styles: []string{"ui.css"}}
	if change != nil {
		change(&m)
	}
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	all := map[string]string{manifestFile: string(b), "ui.mjs": "export default {}", "ui.css": "a{}"}
	for name, content := range files {
		all[name] = content
	}
	return pack(t, all)
}

func TestInstall(t *testing.T) {
	r, _ := diskRegistry(t)
	ctx := t.Context()
	for name, archive := range map[string]string{
		"other id":     uiPackage(t, func(m *sdk.Manifest) { m.ID = "other" }, nil),
		"outside":      uiPackage(t, nil, map[string]string{"../evil": "x"}),
		"newer API":    uiPackage(t, func(m *sdk.Manifest) { m.API = sdk.APIVersion + 1 }, nil),
		"other system": uiPackage(t, func(m *sdk.Manifest) { m.Platforms = []sdk.Platform{sdk.Android} }, nil),
		"no manifest":  pack(t, map[string]string{"a": "b"}),
		"permission":   uiPackage(t, func(m *sdk.Manifest) { m.Permissions = []sdk.Permission{sdk.PermEvents} }, nil),
	} {
		if err := r.Install(ctx, archive, "ui", "a/b", nil); err == nil {
			t.Errorf("%s: installed", name)
		}
	}
	if left, err := os.ReadDir(r.opts.Dir); err != nil || len(left) != 0 || len(r.List()) != 0 {
		t.Fatalf("failed installs left %v, %v", left, err)
	}

	if err := r.Install(ctx, uiPackage(t, nil, nil), "ui", "a/b", nil); err != nil {
		t.Fatal(err)
	}
	info, _ := r.Get("ui")
	if info.Enabled || info.Status != StatusDisabled || info.Repo != "a/b" {
		t.Fatalf("installed %+v", info)
	}
	if err := r.Enable(ctx, "ui", false); err != nil {
		t.Fatal(err)
	}
	first, _ := r.Get("ui")
	status := func(path string) int {
		w := httptest.NewRecorder()
		r.FrontendHandler().ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		return w.Code
	}
	if status(first.FrontendURL) != 200 || status(first.StyleURLs[0]) != 200 || status(strings.Replace(first.FrontendURL, "ui.mjs", manifestFile, 1)) != 404 {
		t.Fatal("wrong files served")
	}

	larger := map[string]string{"assets/sound.ogg": strings.Repeat("x", 5000)}
	if err := r.Install(ctx, uiPackage(t, func(m *sdk.Manifest) { m.Version = "1.1.0" }, larger), "ui", "a/b", nil); err != nil {
		t.Fatal(err)
	}
	second, _ := r.Get("ui")
	if first.Size == 0 || second.Size != first.Size+5000 {
		t.Fatalf("size = %d, then %d with 5000 more bytes", first.Size, second.Size)
	}
	if second.Manifest.Version != "1.1.0" || second.Status != StatusRunning || second.FrontendURL == first.FrontendURL || status(first.FrontendURL) != 404 {
		t.Fatalf("updated %+v", second)
	}
	if err := r.Uninstall(ctx, "ui"); err != nil {
		t.Fatal(err)
	}
	if left, err := os.ReadDir(r.opts.Dir); err != nil || len(left) != 0 || len(r.List()) != 0 {
		t.Fatalf("uninstall left %v, %v", left, err)
	}
	if err := r.Install(ctx, uiPackage(t, nil, nil), "ui", "a/b", nil); err != nil {
		t.Fatal(err)
	}
	if info, _ := r.Get("ui"); info.Enabled {
		t.Fatal("a removed extension came back enabled")
	}
}

func TestInstallTwoOfOneRepository(t *testing.T) {
	r, _ := diskRegistry(t)
	ctx := t.Context()
	version := func(id, version string) string {
		return uiPackage(t, func(m *sdk.Manifest) { m.ID, m.Version = id, version }, nil)
	}
	for _, id := range []string{"clock", "notes"} {
		if err := r.Install(ctx, version(id, "1.0.0"), id, "a/several", nil); err != nil {
			t.Fatal(err)
		}
		if err := r.Enable(ctx, id, false); err != nil {
			t.Fatal(err)
		}
	}
	before, _ := r.Get("notes")
	if err := r.Install(ctx, version("clock", "1.1.0"), "clock", "a/several", nil); err != nil {
		t.Fatal(err)
	}
	clock, _ := r.Get("clock")
	notes, _ := r.Get("notes")
	if clock.Manifest.Version != "1.1.0" || clock.Status != StatusRunning || clock.Repo != "a/several" {
		t.Fatalf("updated %+v", clock)
	}
	if notes.Manifest.Version != "1.0.0" || notes.Status != StatusRunning || notes.FrontendURL != before.FrontendURL || notes.Repo != "a/several" {
		t.Fatalf("the update of clock changed notes: %+v", notes)
	}
	if err := r.Uninstall(ctx, "clock"); err != nil {
		t.Fatal(err)
	}
	if left := r.List(); len(left) != 1 || left[0].Manifest.ID != "notes" || left[0].Status != StatusRunning {
		t.Fatalf("after removing clock: %+v", left)
	}
}

func TestInstallKeepsOtherFolders(t *testing.T) {
	r, _ := diskRegistry(t)
	broken := filepath.Join(r.opts.Dir, "ui")
	neighbor := filepath.Join(r.opts.Dir, "other.old")
	leftover := filepath.Join(r.opts.Dir, replacedPrefix+"1")
	for _, dir := range []string{broken, neighbor, filepath.Join(leftover, "ui"), filepath.Join(leftover, "lost")} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	r.Load()
	if _, err := os.Stat(leftover); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("leftover: %v", err)
	}
	if err := r.Install(t.Context(), uiPackage(t, nil, nil), "ui", "a/b", nil); err == nil {
		t.Error("installed over an unknown folder")
	}
	other := func(m *sdk.Manifest) { m.ID = "other" }
	for range 2 {
		if err := r.Install(t.Context(), uiPackage(t, other, nil), "other", "a/b", nil); err != nil {
			t.Fatal(err)
		}
	}
	for _, dir := range []string{broken, neighbor, filepath.Join(r.opts.Dir, "lost")} {
		if _, err := os.Stat(dir); err != nil {
			t.Error(err)
		}
	}
}

func TestReload(t *testing.T) {
	r, _ := diskRegistry(t)
	dir := filepath.Join(r.opts.Dir, "ui")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	m := sdk.Manifest{API: 1, ID: "ui", Name: "UI", Version: "1.0.0", Frontend: "ui.mjs"}
	writeManifest(t, dir, m)
	if err := r.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := r.Enable(t.Context(), "ui", false); err != nil {
		t.Fatal(err)
	}
	m.API = sdk.APIVersion + 1
	writeManifest(t, dir, m)
	if err := r.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
	if info, _ := r.Get("ui"); info.Status != StatusUnsupported || !strings.Contains(info.Error, "update Wailscord") {
		t.Fatalf("reloaded %+v", info)
	}
	if err := r.Enable(t.Context(), "ui", false); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("enabled: %v", err)
	}
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := r.Reload(t.Context()); err != nil || len(r.List()) != 0 {
		t.Fatalf("after removal: %v, %v", r.List(), err)
	}
}

func TestFrontendHostCalls(t *testing.T) {
	r, _ := diskRegistry(t)
	if err := r.Install(t.Context(), uiPackage(t, func(m *sdk.Manifest) { m.Permissions = []sdk.Permission{sdk.PermDiscordRead} }, nil), "ui", "", []sdk.Permission{sdk.PermDiscordRead}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.CallHost(t.Context(), "ui", "discord.request", json.RawMessage(`{"path":"/a"}`)); !errors.Is(err, sdk.ErrNotRunning) {
		t.Fatalf("stopped extension: %v", err)
	}
	if err := r.Enable(t.Context(), "ui", false); err != nil {
		t.Fatal(err)
	}
	if out, err := r.CallHost(t.Context(), "ui", "discord.request", json.RawMessage(`{"path":"/a"}`)); err != nil || !strings.Contains(string(out.(json.RawMessage)), "/a") {
		t.Fatalf("read = %v, %v", out, err)
	}
	empty, err := r.CallHost(t.Context(), "ui", "discord.request", json.RawMessage(`{"path":"/empty"}`))
	if raw, encodeErr := json.Marshal(empty); err != nil || encodeErr != nil || string(raw) != "null" {
		t.Fatalf("answer without a body = %s, %v, %v", raw, err, encodeErr)
	}
	for _, call := range [][2]string{{"discord.request", `{"method":"DELETE","path":"/a"}`}, {"storage.get", `{"key":"a"}`}, {"fetch", `{"url":"https://example.com"}`}} {
		if _, err := r.CallHost(t.Context(), "ui", call[0], json.RawMessage(call[1])); !errors.Is(err, sdk.ErrPermission) {
			t.Errorf("%s: %v", call[0], err)
		}
	}
}
