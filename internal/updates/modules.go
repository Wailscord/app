package updates

import (
	"encoding/json/v2"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/updates/distro"
)

type Module struct {
	Version  int    `json:"version"`
	Required bool   `json:"required"`
	SHA256   string `json:"sha256"`
}

const PinnedHostSHA256 = "3e01cc533f93ddc13227575875ed2cc1dbc8cf215f50912a33ee772001bc1a64"

func PinnedModules() map[string]Module {
	return map[string]Module{
		"discord_cloudsync":     {1, false, "98555d31dbf66391c8e91834e06b3c3e161e6d06d65a4bbaf45361998c3b791b"},
		"discord_desktop_core":  {1, true, "ac5383bda08a130c325b06f719a0b4a333cb4a3e55b790eab283bcf6dce35ce1"},
		"discord_dispatch":      {1, false, "1df4b953d79bbbe071ce6cee191155292707ba5f855881ce7820ca00fc67a9bf"},
		"discord_erlpack":       {1, true, "879d5cfeb7ceae336fb88f8e0e45950445c40c79b69f4c50c8e871e3ebd89cb7"},
		"discord_game_utils":    {1, false, "71c82dcd6a0a74c97aca3f2821351a9afd28e3b4ec06e880fc6c2847bb795606"},
		"discord_intents":       {1, true, "067e94a2fcdf739868eab6642f39a90cd2720d44aff5e13d5b6b113e468e2cf5"},
		"discord_krisp":         {1, false, "8bd6c70a10047f72734b6cf36250c63d6b11880d9d8bf5669ca06ab9009bd544"},
		"discord_modules":       {1, false, "881b364a48d54e9f76ab0dda9c652dd7a8386fd2f9f3f3e1084e70019fab6968"},
		"discord_ndi":           {1, false, "28a39f49c64725cbb7baeec38b0a2269356d9a208dbdfdc1671f3375f0c03120"},
		"discord_notifications": {1, true, "9d47c7c4f7526563917e41eff57fd80ba976cbe235436591936863ba9296f5e4"},
		"discord_rpc":           {1, false, "12ae0c2fa6c40cd281fba6615fb2cddb4b2e61a04ed3989d23303419a7e5a8ab"},
		"discord_spellcheck":    {1, true, "30da411b8b95d0ba1f258abfc76eec2d8d062a8d3491ac8f9ecc1188b9e82bda"},
		"discord_sysimg":        {1, false, "fc26d786a1236f7b10a2e1b0c0ff0ac15093dad5317016b8da9ec57b9fc87b95"},
		"discord_utils":         {1, true, "727b660298af7348a9ec735d2d94852b30a84fca5a3dca244b315613a7b16837"},
		"discord_voice":         {1, true, "ceab4668761b54032f71d17c813cd1d1b145777fd62508ae0e8dbd6098cbf063"},
		"discord_webauthn":      {1, false, "a9eb362a8a6f242e6066abc1bfa59f13cf400163e366010c760c3692787b1e3d"},
		"discord_zstd":          {1, false, "5732abbd390890f95bee8d687548a361a71a16df822d9d7a7c9b118119b9f36f"},
	}
}

func (m manifest) packages() (map[string]Module, error) {
	var modules map[string]struct {
		Full distro.Package `json:"full"`
	}
	var required []string
	if err := json.Unmarshal(m.Modules, &modules); err != nil || len(modules) == 0 {
		return nil, errors.New("host manifest: invalid module inventory")
	}
	if err := json.Unmarshal(m.RequiredModules, &required); err != nil || required == nil {
		return nil, errors.New("host manifest: invalid required module list")
	}
	out := make(map[string]Module, len(modules))
	for name, pkg := range modules {
		f := pkg.Full
		if !distro.ModuleName.MatchString(name) || f.Host != m.Full.Host || f.Version == 0 || !f.Valid() {
			return nil, errors.New("host manifest: invalid module package")
		}
		out[name] = Module{Version: int(f.Version), SHA256: strings.ToLower(f.SHA256)}
	}
	for _, name := range required {
		pkg, ok := out[name]
		if !ok || pkg.Required {
			return nil, errors.New("host manifest: invalid required module list")
		}
		pkg.Required = true
		out[name] = pkg
	}
	return out, nil
}

func (s *Status) compareModules() {
	pinned := s.Pinned.Modules
	if len(pinned) == 0 {
		return
	}
	var changes []string
	if s.LatestHost == s.Pinned.HostVersion && s.LatestModules != nil {
		for name, pkg := range pinned {
			if s.LatestModules[name] != pkg {
				changes = append(changes, name)
			}
		}
		for name := range s.LatestModules {
			if _, ok := pinned[name]; !ok {
				changes = append(changes, name)
			}
		}
		s.ModulesOutdated = len(changes) > 0
	}
	if in := s.Installed; in != nil && in.HostVersion == s.Pinned.HostVersion {
		for name, version := range in.Modules {
			if version > pinned[name].Version {
				changes = append(changes, name)
			}
		}
	}
	slices.Sort(changes)
	s.ModuleChanges = slices.Compact(changes)
}

type installerVersion struct {
	Host struct {
		Name     string `json:"name"`
		Channel  string `json:"release_channel"`
		Platform string `json:"platform"`
		Arch     string `json:"arch"`
	} `json:"host"`
	Version []int `json:"version"`
}

type installedModule struct {
	InstallState string `json:"install_state"`
	Revision     struct {
		Module struct {
			Name        string           `json:"name"`
			HostVersion installerVersion `json:"host_version"`
		} `json:"module"`
		Version int `json:"version"`
	} `json:"module_version"`
}

func (in *installedCheck) readModules(h *installedHost, o Options) {
	if h == nil || len(h.Modules) == 0 {
		return
	}
	var modules []installedModule
	if err := json.Unmarshal(h.Modules, &modules); err != nil {
		in.problem("Could not read the installed Discord modules in installer.db", in.HostVersion == in.pinned.HostVersion && len(in.pinned.Modules) > 0)
		return
	}
	for _, m := range modules {
		if m.InstallState != "Installed" {
			continue
		}
		name := m.Revision.Module.Name
		v := m.Revision.Module.HostVersion
		if !slices.Equal(v.Version, h.HostVersion.Version) || v.Host.Name != "app" || v.Host.Channel != o.Channel ||
			v.Host.Platform != o.Platform || v.Host.Arch != o.Arch || !distro.ModuleName.MatchString(name) || m.Revision.Version < 1 {
			in.Problems = append(in.Problems, fmt.Sprintf("installer.db: invalid module record for app-%s", in.HostVersion))
			continue
		}
		if in.Modules == nil {
			in.Modules = make(map[string]int)
		}
		in.Modules[name] = max(in.Modules[name], m.Revision.Version)
	}
}
