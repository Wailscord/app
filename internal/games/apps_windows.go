package games

import (
	"path/filepath"
	"strings"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

const catalogOS = "win32"

var (
	user32          = windows.NewLazySystemDLL("user32.dll")
	getWindow       = user32.NewProc("GetWindow")
	getWindowLength = user32.NewProc("GetWindowTextLengthW")
)

const ownerWindow = 4

var openWindows struct {
	sync.Mutex
	pids map[uint32]bool
}

var addWindow = windows.NewCallback(func(window windows.HWND, _ uintptr) uintptr {
	owner, _, _ := getWindow.Call(uintptr(window), ownerWindow)
	title, _, _ := getWindowLength.Call(uintptr(window))
	var pid uint32
	if owner == 0 && title != 0 && windows.IsWindowVisible(window) {
		_, _ = windows.GetWindowThreadProcessId(window, &pid)
	}
	if pid != 0 {
		openWindows.pids[pid] = true
	}
	return 1
})

func windowProcesses() (map[uint32]bool, error) {
	openWindows.Lock()
	defer openWindows.Unlock()
	pids := map[uint32]bool{}
	openWindows.pids = pids
	return pids, windows.EnumWindows(addWindow, nil)
}

func inspect(pid uint32) (program string, started int64) {
	process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return "", 0
	}
	defer func() { _ = windows.CloseHandle(process) }()
	buffer := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(buffer))
	if windows.QueryFullProcessImageName(process, 0, &buffer[0], &size) != nil {
		return "", 0
	}
	var created, exited, kernel, user windows.Filetime
	if windows.GetProcessTimes(process, &created, &exited, &kernel, &user) != nil {
		return "", 0
	}
	return windows.UTF16ToString(buffer[:size]), created.Nanoseconds() / 1e6
}

func runningApps() ([]Candidate, error) {
	pids, err := windowProcesses()
	if err != nil {
		return nil, err
	}
	apps := []Candidate{}
	seen := map[string]bool{}
	for pid := range pids {
		program, _ := inspect(pid)
		if program == "" || pid == windows.GetCurrentProcessId() || seen[program] {
			continue
		}
		seen[program] = true
		apps = append(apps, Candidate{ID: program, Name: productName(program)})
	}
	return apps, nil
}

func productName(program string) string {
	name := strings.TrimSuffix(filepath.Base(program), filepath.Ext(program))
	size, err := windows.GetFileVersionInfoSize(program, nil)
	if err != nil || size == 0 {
		return name
	}
	info := make([]byte, size)
	if windows.GetFileVersionInfo(program, 0, size, unsafe.Pointer(&info[0])) != nil {
		return name
	}
	var languages *[2]uint16
	var length uint32
	if windows.VerQueryValue(unsafe.Pointer(&info[0]), `\VarFileInfo\Translation`, unsafe.Pointer(&languages), &length) != nil || length < 4 {
		return name
	}
	var value *uint16
	if windows.VerQueryValue(unsafe.Pointer(&info[0]), versionField(*languages, "ProductName"), unsafe.Pointer(&value), &length) != nil || length == 0 {
		return name
	}
	if product := strings.TrimSpace(windows.UTF16PtrToString(value)); validName(product) {
		return product
	}
	return name
}

func versionField(language [2]uint16, name string) string {
	const digits = "0123456789abcdef"
	field := []byte(`\StringFileInfo\`)
	for _, part := range language {
		for shift := 12; shift >= 0; shift -= 4 {
			field = append(field, digits[part>>shift&15])
		}
	}
	return string(field) + `\` + name
}

func runningApp(id string) (started int64, active bool) {
	if id == "" {
		return 0, false
	}
	pids, err := windowProcesses()
	if err != nil {
		return 0, false
	}
	var front uint32
	_, _ = windows.GetWindowThreadProcessId(windows.GetForegroundWindow(), &front)
	for pid := range pids {
		program, start := inspect(pid)
		if !strings.EqualFold(program, id) {
			continue
		}
		if started == 0 || start < started {
			started = start
		}
		active = active || pid == front
	}
	return started, active
}

func locateApp(id string) (path string, running bool) {
	if !filepath.IsAbs(id) {
		return "", false
	}
	if started, _ := runningApp(id); started != 0 {
		return id, true
	}
	if _, err := windows.GetFileAttributes(windows.StringToUTF16Ptr(id)); err != nil {
		return "", false
	}
	return id, false
}
