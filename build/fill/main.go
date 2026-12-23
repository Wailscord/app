package main

import (
	"bytes"
	"log"
	"os"
)

func main() {
	if len(os.Args) != 4 {
		log.Fatal("usage: fill <version> <template> <output>")
	}
	template, err := os.ReadFile(os.Args[2])
	if err != nil {
		log.Fatal(err)
	}
	if err := os.WriteFile(os.Args[3], bytes.ReplaceAll(template, []byte("0.0.0"), []byte(os.Args[1])), 0o644); err != nil {
		log.Fatal(err)
	}
}
