package identity

import (
	"cmp"
	"errors"
	"slices"
	"strings"
)

type Host struct {
	OSVersion          string
	KernelRelease      string
	Arch               string
	AppArch            string
	PreferredLanguages []string
	Timezone           string
	Phone              *Phone
}

type Phone struct {
	Device    string
	Model     string
	SDK       string
	Installer string
}

var referenceMac = Host{OSVersion: "27.2.1", KernelRelease: "27.2.0", Arch: "arm64", AppArch: "arm64"}

func referenceHost(languages []string, timezone string) Host {
	h := referenceMac
	h.PreferredLanguages, h.Timezone = languages, timezone
	return h
}

func localeLanguages(getenv func(string) string) []string {
	locale := cmp.Or(getenv("LC_ALL"), getenv("LC_MESSAGES"), getenv("LANG"))
	if languageTag(locale) == "" {
		return nil
	}
	var out []string
	for name := range strings.SplitSeq(getenv("LANGUAGE")+":"+locale, ":") {
		if tag := languageTag(name); tag != "" && !slices.Contains(out, tag) {
			out = append(out, tag)
		}
	}
	return out
}

func languageTag(locale string) string {
	name, _, _ := strings.Cut(locale, ".")
	name, modifier, _ := strings.Cut(name, "@")
	if name == "C" || name == "POSIX" {
		return ""
	}
	language, region, ok := strings.Cut(name, "_")
	switch modifier {
	case "latin":
		language += "-Latn"
	case "cyrillic":
		language += "-Cyrl"
	}
	if ok {
		return language + "-" + region
	}
	return language
}

func (h Host) validate() error {
	switch {
	case h.OSVersion == "":
		return errors.New("identity: host has no OS version")
	case h.Phone != nil:
		return nil
	case h.KernelRelease == "":
		return errors.New("identity: host has no kernel release")
	case h.Arch == "" || h.AppArch == "":
		return errors.New("identity: host has no architecture")
	}
	return nil
}

func (h Host) sdkVersion() string {
	major, _, _ := strings.Cut(h.KernelRelease, ".")
	return major
}

var chromiumLocales = []string{
	"af", "am", "ar", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "en_GB", "es", "es_419", "et", "fa", "fi", "fil",
	"fr", "gu", "he", "hi", "hr", "hu", "id", "it", "ja", "kn", "ko", "lt", "lv", "ml", "mr", "ms", "nb", "nl", "pl",
	"pt_BR", "pt_PT", "ro", "ru", "sk", "sl", "sr", "sv", "sw", "ta", "te", "th", "tr", "uk", "ur", "vi", "zh_CN", "zh_TW",
}

func appLocale(preferred []string) string {
	for _, lang := range preferred {
		if loc, ok := matchLocalization(lang); ok {
			return chromiumLocaleTag(loc)
		}
	}
	return "en-US"
}

func matchLocalization(lang string) (string, bool) {
	tag := strings.ReplaceAll(lang, "_", "-")
	parts := strings.Split(tag, "-")
	language := strings.ToLower(parts[0])
	var script, region string
	for _, p := range parts[1:] {
		switch {
		case len(p) == 4:
			script = p
		case len(p) == 2 || len(p) == 3:
			region = strings.ToUpper(p)
		}
	}
	switch language {
	case "zh":
		if script == "Hant" || (script == "" && (region == "TW" || region == "HK" || region == "MO")) {
			return "zh_TW", true
		}
		return "zh_CN", true
	case "pt":
		if region == "" || region == "BR" {
			return "pt_BR", true
		}
		return "pt_PT", true
	case "es":
		if region == "" || region == "ES" {
			return "es", true
		}
		return "es_419", true
	case "en":
		if region == "" || region == "US" {
			return "en", true
		}
		if slices.Contains([]string{"GB", "AU", "NZ", "IE", "IN", "ZA", "SG", "HK"}, region) {
			return "en_GB", true
		}
		return "en", true
	case "no", "nn":
		return "nb", true
	case "iw":
		return "he", true
	case "tl":
		return "fil", true
	}
	if region != "" && slices.Contains(chromiumLocales, language+"_"+region) {
		return language + "_" + region, true
	}
	if slices.Contains(chromiumLocales, language) {
		return language, true
	}
	return "", false
}

func chromiumLocaleTag(loc string) string {
	if loc == "en" {
		return "en-US"
	}
	return strings.ReplaceAll(loc, "_", "-")
}

func navigatorLanguages(preferred []string) []string {
	app := appLocale(preferred)
	out := make([]string, 0, len(preferred)+1)
	out = append(out, app)
	for _, l := range preferred {
		if l != app {
			out = append(out, l)
		}
	}
	return out
}

var discordLocales = []string{
	"en-US", "en-GB", "zh-CN", "zh-TW", "cs", "da", "nl", "fr", "de", "el", "hu", "it", "ja", "ko", "pl", "pt-BR", "ru",
	"es-419", "es-ES", "sv-SE", "tr", "bg", "uk", "fi", "no", "hr", "ro", "lt", "th", "vi", "hi",
}

func discordLocale(lang string) string {
	if lang == "" {
		return "en-US"
	}
	if slices.Contains(discordLocales, lang) {
		return lang
	}
	parts := strings.Split(lang, "-")
	if slices.Contains(discordLocales, parts[0]) {
		return parts[0]
	}
	if len(parts) == 1 {
		aliases := map[string]string{"es": "es-ES", "nb": "no", "nn": "no"}
		if a, ok := aliases[parts[0]]; ok && slices.Contains(discordLocales, a) {
			return a
		}
	}
	if parts[0] == "zh" && len(parts) > 1 && parts[1] == "Hant" {
		return "zh-TW"
	}
	for _, l := range discordLocales {
		if p, _, _ := strings.Cut(l, "-"); p == parts[0] {
			return l
		}
	}
	return "en-US"
}

func acceptLanguage(langs []string) string {
	var b strings.Builder
	q := 10
	for i, l := range langs {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(l)
		if q != 10 {
			b.WriteString(";q=0.")
			b.WriteByte(byte('0' + q))
		}
		q = max(q-1, 1)
	}
	return b.String()
}

func parseDefaultsArray(s string) []string {
	s = strings.TrimSpace(s)
	s = strings.TrimSuffix(strings.TrimPrefix(s, "("), ")")
	var out []string
	for item := range strings.SplitSeq(s, ",") {
		item = strings.Trim(strings.TrimSpace(item), `"`)
		if item != "" {
			out = append(out, item)
		}
	}
	return out
}

func normalizeOSVersion(v string) string {
	parts := strings.Split(strings.TrimSpace(v), ".")
	for len(parts) < 3 {
		parts = append(parts, "0")
	}
	return strings.Join(parts, ".")
}
