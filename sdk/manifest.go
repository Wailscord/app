package sdk

import (
	"errors"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"slices"
	"strings"
)

// APIVersion is the version of the extension API that this package describes.
// Wailscord runs an extension only if it supports the version in the manifest.
const APIVersion = 1

// Manifest describes an extension. It is the content of manifest.json.
type Manifest struct {
	// Schema lets editors check the file. Wailscord ignores it.
	Schema string `json:"$schema,omitempty"`
	// API is the extension API version the extension was written for.
	API int `json:"api"`
	// ID consists of lowercase words and digits joined by ".", "-" or "_". It must never change.
	ID   string `json:"id"`
	Name string `json:"name"`
	// Version is a semantic version. The release action replaces it with the Git tag if the repository has a single extension.
	Version     string `json:"version"`
	Description string `json:"description,omitempty"`
	Author      string `json:"author,omitempty"`
	// Platforms lists the systems the extension supports. Leave it out if it runs everywhere.
	// An extension with a native backend must list its systems.
	Platforms []Platform `json:"platforms,omitempty"`
	// Requires names other extensions this one works with.
	Requires []Dependency `json:"requires,omitempty"`
	// Provides lists the services the backend registers with [Host.Provide].
	Provides []string `json:"provides,omitempty"`
	// Permissions lists what the extension may do through Wailscord. The user sees them before installing it.
	Permissions []Permission `json:"permissions,omitempty"`
	// Settings are the options shown on the extension's card.
	Settings []Setting `json:"settings,omitempty"`
	// Tools are what AI agents can do with the extension through the MCP extension.
	Tools []Tool `json:"tools,omitempty"`
	// Frontend is the path of an ES module that Wailscord loads into its window.
	Frontend string `json:"frontend,omitempty"`
	// Styles are paths of CSS files that apply while the frontend is active.
	Styles []string `json:"styles,omitempty"`
	// Backend is a program that runs beside the window.
	Backend *Backend `json:"backend,omitempty"`
}

// Platform is a system Wailscord runs on.
type Platform string

// Systems Wailscord runs on.
const (
	MacOS   Platform = "macos"
	Windows Platform = "windows"
	Linux   Platform = "linux"
	Android Platform = "android"
)

// Platforms lists every system Wailscord runs on.
var Platforms = []Platform{MacOS, Windows, Linux, Android}

// PlatformOf returns the platform for a value of [runtime.GOOS], or an empty string for an unknown one.
func PlatformOf(goos string) Platform {
	if goos == "darwin" {
		return MacOS
	}
	if p := Platform(goos); slices.Contains(Platforms, p) {
		return p
	}
	return ""
}

// GOOS returns the platform's name in Go.
func (p Platform) GOOS() string {
	if p == MacOS {
		return "darwin"
	}
	return string(p)
}

// Backend names the program of an extension. Set exactly one field.
// Both kinds speak the same protocol over standard input and output.
type Backend struct {
	// WASM is the path of a WebAssembly module for WASI preview 1. It runs on every system in a sandbox.
	WASM string `json:"wasm,omitempty"`
	// Native is the path of an executable, without the ".exe" it has on Windows.
	// It runs with the user's permissions and does not work on Android.
	Native string `json:"native,omitempty"`
}

// Dependency names another extension and the versions this one works with.
type Dependency struct {
	ID string `json:"id"`
	// Version is a constraint such as "^1.2.0", ">=1.0.0 <2.0.0" or "1.x". Leave it out to accept any version.
	Version string `json:"version,omitempty"`
	// Optional dependencies don't keep the extension from starting. Follow their services with [Host.WatchService].
	Optional bool `json:"optional,omitempty"`
}

// Permission is something an extension may do through Wailscord.
type Permission string

// Permissions an extension can ask for.
const (
	// PermDiscordRead allows GET requests to Discord and reading [State].
	PermDiscordRead Permission = "discord.read"
	// PermDiscordWrite allows other requests, uploads and changes to user settings.
	PermDiscordWrite Permission = "discord.write"
	// PermGateway allows sending gateway commands.
	PermGateway Permission = "discord.gateway"
	// PermEvents allows subscribing to gateway events and connection changes.
	PermEvents Permission = "events"
	// PermServices allows using services of other extensions.
	PermServices Permission = "services"
	// PermTools allows listing and calling the tools of other extensions.
	PermTools Permission = "tools"
	// PermExtensions allows listing other extensions, turning them on or off and changing their settings.
	PermExtensions Permission = "extensions"
	// PermStorage allows the key-value store.
	PermStorage Permission = "storage"
	// PermNetwork allows HTTP requests to other sites.
	PermNetwork Permission = "network"
)

// Permissions lists every permission.
var Permissions = []Permission{PermDiscordRead, PermDiscordWrite, PermGateway, PermEvents, PermServices, PermTools, PermExtensions, PermStorage, PermNetwork}

// SettingType is the control a setting is edited with.
type SettingType string

// Setting types.
const (
	SettingBool   SettingType = "bool"
	SettingString SettingType = "string"
	SettingNumber SettingType = "number"
	SettingSelect SettingType = "select"
	// SettingSecret is a password field. The window never gets its value back.
	SettingSecret SettingType = "secret"
)

// Setting is an option on the extension's card.
type Setting struct {
	Key         string      `json:"key"`
	Label       string      `json:"label"`
	Description string      `json:"description,omitempty"`
	Type        SettingType `json:"type"`
	Default     any         `json:"default,omitempty"`
	// Options are the choices of a select setting.
	Options []SelectOption `json:"options,omitempty"`
	// Requires is the ID of a declared dependency. The setting shows only while that extension runs.
	Requires string `json:"requires,omitempty"`
}

// SelectOption is a choice of a select setting.
type SelectOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

var idPattern = regexp.MustCompile(`^[a-z0-9]+([._-][a-z0-9]+)*$`)

// Validate reports every mistake in the manifest.
func (m Manifest) Validate() error {
	var errs []error
	fail := func(format string, args ...any) { errs = append(errs, fmt.Errorf(format, args...)) }
	if m.API < 1 {
		fail("api must name the extension API version, currently %d", APIVersion)
	}
	if len(m.ID) > 64 || !idPattern.MatchString(m.ID) {
		fail("invalid id %q", m.ID)
	}
	if m.Name == "" {
		fail("name is required")
	}
	if _, err := ParseVersion(m.Version); err != nil {
		fail("version: %w", err)
	}
	for _, p := range m.Platforms {
		if !slices.Contains(Platforms, p) {
			fail("unknown platform %q", p)
		}
	}
	for _, p := range m.Permissions {
		if !slices.Contains(Permissions, p) {
			fail("unknown permission %q", p)
		}
	}
	errs = append(errs, m.validateFiles()...)
	errs = append(errs, m.validateDependencies()...)
	errs = append(errs, m.validateSettings()...)
	names := map[string]bool{}
	for _, t := range m.Tools {
		if names[t.Name] {
			fail("duplicate tool %q", t.Name)
		}
		names[t.Name] = true
		if err := t.validate(); err != nil {
			errs = append(errs, err)
		}
		if t.Frontend && m.Frontend == "" || !t.Frontend && m.Backend == nil {
			fail("tool %q has nothing that runs it", t.Name)
		}
	}
	return errors.Join(errs...)
}

func (m Manifest) validateFiles() []error {
	var errs []error
	if m.Frontend != "" && (!ValidPath(m.Frontend) || !slices.Contains([]string{".js", ".mjs"}, path.Ext(m.Frontend))) {
		errs = append(errs, fmt.Errorf("invalid frontend module path %q", m.Frontend))
	}
	for _, s := range m.Styles {
		if m.Frontend == "" || !ValidPath(s) || path.Ext(s) != ".css" {
			errs = append(errs, fmt.Errorf("invalid style path %q", s))
		}
	}
	b := m.Backend
	if b == nil {
		return errs
	}
	switch {
	case (b.WASM == "") == (b.Native == ""):
		errs = append(errs, errors.New("backend needs either wasm or native"))
	case b.WASM != "" && (!ValidPath(b.WASM) || path.Ext(b.WASM) != ".wasm"):
		errs = append(errs, fmt.Errorf("invalid wasm path %q", b.WASM))
	case b.Native != "" && !ValidPath(b.Native):
		errs = append(errs, fmt.Errorf("invalid native path %q", b.Native))
	case b.Native != "" && (len(m.Platforms) == 0 || slices.Contains(m.Platforms, Android)):
		errs = append(errs, errors.New("an extension with a native backend must list its platforms, and Android can't run one"))
	}
	return errs
}

func (m Manifest) validateDependencies() []error {
	var errs []error
	seen := map[string]bool{}
	for _, d := range m.Requires {
		if !idPattern.MatchString(d.ID) {
			errs = append(errs, fmt.Errorf("invalid dependency id %q", d.ID))
		}
		if d.ID == m.ID {
			errs = append(errs, errors.New("an extension cannot depend on itself"))
		}
		if seen[d.ID] {
			errs = append(errs, fmt.Errorf("duplicate dependency %q", d.ID))
		}
		seen[d.ID] = true
		if _, err := ParseConstraint(d.Version); err != nil {
			errs = append(errs, fmt.Errorf("dependency %q: %w", d.ID, err))
		}
	}
	return errs
}

func (m Manifest) validateSettings() []error {
	var errs []error
	keys := map[string]bool{}
	for _, s := range m.Settings {
		if s.Key == "" || keys[s.Key] {
			errs = append(errs, fmt.Errorf("setting key %q is empty or duplicated", s.Key))
		}
		keys[s.Key] = true
		if err := s.validate(); err != nil {
			errs = append(errs, fmt.Errorf("setting %q: %w", s.Key, err))
		}
		if _, declared := m.Dependency(s.Requires); s.Requires != "" && !declared {
			errs = append(errs, fmt.Errorf("setting %q requires %q, which is not a dependency", s.Key, s.Requires))
		}
	}
	return errs
}

func (s Setting) validate() error {
	if s.Label == "" {
		return errors.New("label is required")
	}
	fits := s.Default == nil
	switch s.Type {
	case SettingBool:
		_, ok := s.Default.(bool)
		fits = fits || ok
	case SettingNumber:
		_, ok := s.Default.(float64)
		fits = fits || ok
	case SettingString, SettingSecret:
		_, ok := s.Default.(string)
		fits = fits || ok
	case SettingSelect:
		if len(s.Options) == 0 {
			return errors.New("a select needs options")
		}
		fits = fits || slices.ContainsFunc(s.Options, func(o SelectOption) bool { return o.Value == s.Default })
	default:
		return fmt.Errorf("unknown type %q", s.Type)
	}
	if !fits {
		return fmt.Errorf("the default %v doesn't fit the type %q", s.Default, s.Type)
	}
	return nil
}

// Supports reports whether the extension runs on p.
func (m Manifest) Supports(p Platform) bool {
	return len(m.Platforms) == 0 || slices.Contains(m.Platforms, p)
}

// Allows reports whether the manifest asks for p.
func (m Manifest) Allows(p Permission) bool { return slices.Contains(m.Permissions, p) }

// Dependency returns the declared dependency on id.
func (m Manifest) Dependency(id string) (Dependency, bool) {
	i := slices.IndexFunc(m.Requires, func(d Dependency) bool { return d.ID == id })
	if i < 0 {
		return Dependency{}, false
	}
	return m.Requires[i], true
}

// ValidPath reports whether file is a relative path inside the extension's folder that can be part of a URL.
func ValidPath(file string) bool {
	return file != "." && fs.ValidPath(file) && !strings.ContainsAny(file, "\\?#%:\x00")
}
