//go:build linux && !android

package games

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/jezek/xgb"
	"github.com/jezek/xgb/xproto"
)

const (
	catalogOS      = "linux"
	ticksPerSecond = 100
)

type processTable string

var liveProcesses = processTable("/proc")

func (t processTable) pids() []int {
	dir, err := os.Open(string(t))
	if err != nil {
		return nil
	}
	defer dir.Close()
	names, _ := dir.Readdirnames(-1)
	pids := make([]int, 0, len(names))
	for _, name := range names {
		if pid, err := strconv.Atoi(name); err == nil {
			pids = append(pids, pid)
		}
	}
	return pids
}

func (t processTable) file(pid int, name string) string {
	return filepath.Join(string(t), strconv.Itoa(pid), name)
}

func (t processTable) program(pid int) string {
	program, err := os.Readlink(t.file(pid, "exe"))
	if err != nil {
		return ""
	}
	program = strings.TrimSuffix(program, " (deleted)")
	if !strings.HasPrefix(filepath.Base(program), "wine") {
		return program
	}
	arguments, _ := os.ReadFile(t.file(pid, "cmdline"))
	command, _, _ := bytes.Cut(arguments, []byte{0})
	if wineProgram(string(command)) {
		return string(command)
	}
	return ""
}

func wineProgram(path string) bool {
	lower := strings.ToLower(path)
	return len(lower) > 3 && lower[1:3] == `:\` && strings.HasSuffix(lower, ".exe") && !strings.HasPrefix(lower[1:], `:\windows\`)
}

func (t processTable) started(pid int) int64 {
	stat, err := os.ReadFile(t.file(pid, "stat"))
	if err != nil {
		return 0
	}
	fields := strings.Fields(string(stat[bytes.LastIndexByte(stat, ')')+1:]))
	if len(fields) < 20 {
		return 0
	}
	ticks, err := strconv.ParseInt(fields[19], 10, 64)
	if err != nil {
		return 0
	}
	return t.booted()*1000 + ticks*1000/ticksPerSecond
}

func (t processTable) booted() int64 {
	stat, _ := os.ReadFile(filepath.Join(string(t), "stat"))
	_, after, _ := strings.Cut(string(stat), "\nbtime ")
	line, _, _ := strings.Cut(after, "\n")
	seconds, _ := strconv.ParseInt(line, 10, 64)
	return seconds
}

func (t processTable) graphical(pid int) bool {
	maps, err := os.ReadFile(t.file(pid, "maps"))
	return err == nil && (bytes.Contains(maps, []byte("/libX11")) || bytes.Contains(maps, []byte("/libxcb")) ||
		bytes.Contains(maps, []byte("/libwayland-client")))
}

func (t processTable) apps(names map[string]string) []Candidate {
	apps := []Candidate{}
	seen := map[string]bool{}
	for _, pid := range t.pids() {
		program := t.program(pid)
		if program == "" || pid == os.Getpid() || seen[program] {
			continue
		}
		name := appName(program, names)
		if name == "" && !systemProgram(program) && t.graphical(pid) {
			name = filepath.Base(program)
		}
		if name == "" {
			continue
		}
		seen[program] = true
		apps = append(apps, Candidate{ID: program, Name: name})
	}
	return apps
}

func appName(program string, names map[string]string) string {
	path := strings.ReplaceAll(program, `\`, "/")
	if _, game, ok := strings.Cut(path, "/steamapps/common/"); ok {
		folder, _, _ := strings.Cut(game, "/")
		if strings.HasPrefix(folder, "SteamLinuxRuntime") || strings.HasPrefix(folder, "Proton") {
			return ""
		}
		return folder
	}
	base := filepath.Base(path)
	if wineProgram(program) {
		return base[:len(base)-len(".exe")]
	}
	return names[base]
}

func systemProgram(program string) bool {
	return strings.HasPrefix(filepath.Base(program), "WebKit") ||
		slices.ContainsFunc([]string{"/usr/", "/bin/", "/sbin/", "/lib/", "/lib64/", "/snap/", "/nix/", "/app/"},
			func(root string) bool { return strings.HasPrefix(program, root) })
}

func runningApps() ([]Candidate, error) { return liveProcesses.apps(desktopNames()), nil }

func runningApp(id string) (started int64, active bool) {
	if id == "" {
		return 0, false
	}
	var pids []int
	for _, pid := range liveProcesses.pids() {
		if liveProcesses.program(pid) != id {
			continue
		}
		if start := liveProcesses.started(pid); start != 0 && (started == 0 || start < started) {
			started = start
		}
		pids = append(pids, pid)
	}
	return started, started != 0 && slices.Contains(pids, frontProcess())
}

func frontProcess() int {
	if os.Getenv("DISPLAY") == "" {
		return 0
	}
	x, err := xgb.NewConn()
	if err != nil {
		return 0
	}
	defer x.Close()
	window := windowProperty(x, xproto.Setup(x).DefaultScreen(x).Root, "_NET_ACTIVE_WINDOW")
	if window == 0 {
		return 0
	}
	return int(windowProperty(x, xproto.Window(window), "_NET_WM_PID"))
}

func windowProperty(x *xgb.Conn, window xproto.Window, name string) uint32 {
	atom, err := xproto.InternAtom(x, true, uint16(len(name)), name).Reply()
	if err != nil || atom.Atom == xproto.AtomNone {
		return 0
	}
	property, err := xproto.GetProperty(x, false, window, atom.Atom, xproto.GetPropertyTypeAny, 0, 1).Reply()
	if err != nil || property.Format != 32 || len(property.Value) < 4 {
		return 0
	}
	return xgb.Get32(property.Value)
}

func locateApp(id string) (path string, running bool) {
	if id == "" {
		return "", false
	}
	named := !strings.ContainsAny(id, `/\`)
	for _, pid := range liveProcesses.pids() {
		program := liveProcesses.program(pid)
		if program == id || named && filepath.Base(program) == id {
			return program, true
		}
	}
	if named {
		if desktopNames()[id] == "" {
			return "", false
		}
		return id, false
	}
	file := id
	if wineProgram(id) {
		if id[0] != 'Z' && id[0] != 'z' {
			return "", false
		}
		file = strings.ReplaceAll(id[2:], `\`, "/")
	}
	if _, err := os.Stat(file); err != nil {
		return "", false
	}
	return id, false
}
