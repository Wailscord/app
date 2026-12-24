# Your first extension

You need [Go](https://go.dev/dl/) 1.27 and [Node.js](https://nodejs.org) 24 or newer.

## Start from the template

Open the [extension template](https://github.com/Wailscord/extension-template), choose Use this template and clone your new repository. It contains a small extension that counts the words of a message:

| File | What it is |
|---|---|
| `manifest.json` | Name, version, settings and permissions |
| `main.go` | The backend |
| `main_test.go` | A test that runs the backend without Wailscord |
| `frontend/index.tsx` | The frontend |
| `.github/workflows/release.yml` | Builds a release when you push a tag |

Start by changing `id`, `name`, `description` and `author` in `manifest.json`. The ID identifies your extension forever, so choose one that nobody else uses.

## Build it

```sh
npm install
npm run build
go tool wailscord-ext build
```

`npm run build` puts the frontend into `dist`. `go tool wailscord-ext build` compiles the backend to `backend.wasm` and checks that every file in the manifest exists.

## Try it

In Wailscord, open Settings > Extensions, choose Open extensions folder and link your project into that folder:

```sh
ln -s "$PWD" "<extensions folder>/word-count"
```

On Windows, run `mklink /J "<extensions folder>\word-count" "%CD%"` in a command prompt instead.

Choose Reload and turn the extension on. To see it work, right-click a message and pick Count Words. Build again and choose Reload whenever you change something.

## Test it

The package `sdktest` starts your backend inside a normal Go test and speaks the real protocol with it, so a call in your test also fails if your manifest lacks its permission.

```go
func TestCount(t *testing.T) {
	client := sdktest.New(t, nil)
	ext := client.Start(sdktest.ReadManifest(t, "manifest.json"), start)

	var words int
	err := ext.Call(t.Context(), "count", map[string]string{"text": "two words"}, &words)
	if err != nil || words != 2 {
		t.Fatal(words, err)
	}
}
```

## Publish it

Commit and push your changes, including `package-lock.json` and `go.sum`. Then add the topic `wailscord-extension` to your repository and push a tag:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The template's action then creates the release. [Publishing](/guide/publishing) explains what happens next and how to keep [several extensions in one repository](/guide/publishing#several-extensions-in-one-repository).
