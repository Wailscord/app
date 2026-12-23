package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/doc"
	"go/doc/comment"
	"go/format"
	"go/parser"
	"go/token"
	"log"
	"os"
	"path/filepath"
	"strings"
)

const module = "github.com/Wailscord/app/sdk"

type page struct {
	fset *token.FileSet
	pkg  *doc.Package
	out  *bytes.Buffer
	deep string
}

func main() {
	var sdk, packages bytes.Buffer
	sdk.WriteString("# Go SDK\n\n```go\nimport \"" + module + "\"\n```\n\nThe [guide](/guide/backend) shows how to use it.\n\n")
	if err := write(&sdk, ".", "##"); err != nil {
		log.Fatal(err)
	}
	packages.WriteString("# Go packages\n\nThe SDK comes with a few smaller packages.\n\n")
	for _, dir := range []string{"sdktest", "discord", "snowflake"} {
		packages.WriteString("## " + dir + "\n\n```go\nimport \"" + module + "/" + dir + "\"\n```\n\n")
		if err := write(&packages, dir, "###"); err != nil {
			log.Fatal(err)
		}
	}
	for name, content := range map[string][]byte{"go.md": sdk.Bytes(), "packages.md": packages.Bytes()} {
		if err := os.WriteFile(filepath.Join("docs/reference", name), content, 0o644); err != nil {
			log.Fatal(err)
		}
	}
}

func write(out *bytes.Buffer, dir, deep string) error {
	fset := token.NewFileSet()
	names, err := filepath.Glob(filepath.Join("sdk", dir, "*.go"))
	if err != nil {
		return err
	}
	var files []*ast.File
	for _, name := range names {
		if strings.HasSuffix(name, "_test.go") {
			continue
		}
		file, err := parser.ParseFile(fset, name, nil, parser.ParseComments)
		if err != nil {
			return err
		}
		files = append(files, file)
	}
	pkg, err := doc.NewFromFiles(fset, files, module+"/"+dir)
	if err != nil {
		return err
	}
	p := page{fset: fset, pkg: pkg, out: out, deep: deep}
	p.text(pkg.Doc)
	for _, f := range pkg.Funcs {
		p.function(f, "")
	}
	for _, t := range pkg.Types {
		p.entry(t.Name, t.Doc, t.Decl)
		for _, group := range [][]*doc.Value{t.Consts, t.Vars} {
			for _, v := range group {
				p.values(v)
			}
		}
		for _, f := range t.Funcs {
			p.function(f, "")
		}
		for _, f := range t.Methods {
			p.function(f, t.Name+".")
		}
	}
	for _, group := range [][]*doc.Value{pkg.Consts, pkg.Vars} {
		for _, v := range group {
			fmt.Fprintf(p.out, "%s %s\n\n", p.deep, strings.Join(v.Names, ", "))
			p.text(v.Doc)
			if len(v.Names) == 1 {
				p.code(v.Decl)
			} else {
				p.values(v)
			}
		}
	}
	return nil
}

func (p page) function(f *doc.Func, receiver string) {
	f.Decl.Body = nil
	p.entry(receiver+f.Name, f.Doc, f.Decl)
}

func (p page) entry(name, text string, decl ast.Decl) {
	fmt.Fprintf(p.out, "%s %s\n\n", p.deep, name)
	p.text(text)
	p.code(decl)
}

func (p page) values(v *doc.Value) {
	for _, name := range v.Names {
		fmt.Fprintf(p.out, "<a id=\"%s\"></a>", strings.ToLower(name))
	}
	p.out.WriteString("\n\n")
	p.code(v.Decl)
}

func (p page) text(text string) {
	printer := p.pkg.Printer()
	printer.DocLinkURL = func(link *comment.DocLink) string {
		if link.ImportPath != "" {
			return ""
		}
		return "#" + p.anchor(link.Recv, link.Name)
	}
	if text = strings.TrimSpace(string(printer.Markdown(p.pkg.Parser().Parse(text)))); text != "" {
		p.out.WriteString(text + "\n\n")
	}
}

func (p page) anchor(receiver, name string) string {
	for _, t := range p.pkg.Types {
		if t.Name != receiver {
			continue
		}
		for _, m := range t.Methods {
			if m.Name == name {
				return strings.ToLower(receiver + "-" + name)
			}
		}
		return strings.ToLower(receiver)
	}
	return strings.ToLower(name)
}

func (p page) code(decl ast.Decl) {
	switch d := decl.(type) {
	case *ast.GenDecl:
		d.Doc = nil
		for _, spec := range d.Specs {
			if t, ok := spec.(*ast.TypeSpec); ok {
				t.Doc = nil
			}
		}
	case *ast.FuncDecl:
		d.Doc = nil
	}
	var b bytes.Buffer
	if err := format.Node(&b, p.fset, decl); err != nil {
		log.Fatal(err)
	}
	p.out.WriteString("```go\n" + b.String() + "\n```\n\n")
}
