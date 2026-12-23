// Command wailscord-ext checks and packages Wailscord extensions.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/Wailscord/app/sdk"
)

const usage = `Run it in the folder with manifest.json.

  wailscord-ext check                  check the manifest and its files
  wailscord-ext build                  compile the Go backend for this computer
  wailscord-ext pack -version v1.2.3   write the files of a GitHub release into the folder "release"`

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "wailscord-ext:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 {
		return errors.New(usage)
	}
	flags := flag.NewFlagSet(args[0], flag.ExitOnError)
	version := flags.String("version", "", "version of the release, for example the Git tag")
	out := flags.String("out", "release", "folder for the release files")
	source := flags.String("source", ".", "Go package of the backend")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	m, err := readManifest()
	if err != nil {
		return err
	}
	p := project{manifest: m, source: *source, out: *out}
	switch args[0] {
	case "check":
		return p.checkFiles()
	case "build":
		if err := p.buildHere(); err != nil {
			return err
		}
		return p.checkFiles()
	case "pack":
		if *version != "" {
			v, err := sdk.ParseVersion(*version)
			if err != nil {
				return err
			}
			p.manifest.Version = v.String()
		}
		return p.pack()
	}
	return fmt.Errorf("unknown command %q\n%s", args[0], usage)
}
