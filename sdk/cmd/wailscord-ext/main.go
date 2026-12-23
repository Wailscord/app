// Command wailscord-ext checks and packages Wailscord extensions.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/Wailscord/app/sdk"
)

const usage = `Run it at the root of your repository, which has a manifest.json or folders extensions/<name>/manifest.json.

  wailscord-ext check                  check the manifest and its files
  wailscord-ext build                  compile the Go backend for this computer
  wailscord-ext pack -version v1.2.3   write the files of a GitHub release into the folder "release"

With several extensions, each command handles all of them or only the ones you name:

  wailscord-ext build clock notes
  wailscord-ext pack -previous previous.json

-previous takes the extension.json of the last release. It fails if an extension changed but kept its version.`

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
	version := flags.String("version", "", "version of the release, for example the Git tag. Only for a single extension")
	out := flags.String("out", "release", "folder for the release files")
	source := flags.String("source", "", "Go package of the backend if it isn't the current folder. Only for a single extension")
	previous := flags.String("previous", "", "extension.json of the previous release. A missing file is fine")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	repo, err := openRepository(flags.Args(), *source)
	if err != nil {
		return err
	}
	if *version != "" {
		if repo.several() {
			return errors.New("-version works only in a repository with a single extension. Here each extension keeps the version of its own manifest.json, so change it there")
		}
		v, err := sdk.ParseVersion(*version)
		if err != nil {
			return err
		}
		repo[0].manifest.Version = v.String()
	}
	switch args[0] {
	case "check":
		return repo.each(project.checkFiles)
	case "build":
		return repo.each(func(p project) error {
			if err := p.buildHere(); err != nil {
				return err
			}
			return p.checkFiles()
		})
	case "pack":
		return repo.pack(*out, *previous)
	}
	return fmt.Errorf("unknown command %q\n%s", args[0], usage)
}
