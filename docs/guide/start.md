# Your first extension

You need [Go](https://go.dev/dl/) 1.27 and [Node.js](https://nodejs.org) 24 or newer.

## Start from the template

Open the [extension template](https://github.com/Wailscord/extension-template), choose Use this template and clone your new repository. The template counts the words of a message. It has these files:

| File | What it is |
|---|---|
| `manifest.json` | Name, version, settings and permissions |
| `main.go` | The backend |
| `main_test.go` | A test that runs the backend without Wailscord |
| `frontend/index.tsx` | The frontend |
| `.github/workflows/release.yml` | Builds a release when you push a tag |

Change `id`, `name`, `description` and `author` in `manifest.json` first. The ID identifies your extension forever, so choose one that nobody else uses.

## Build it

```sh
npm install
npm run build
go tool wailscord-ext build
```

The second command builds the frontend into `dist`. The third compiles the backend to `backend.wasm` and checks that every file in the manifest exists.

## Try it

In Wailscord, open Settings > Extensions and choose Open extensions folder. Link your project into it:

```sh
ln -s "$PWD" "<extensions folder>/word-count"
```

On Windows, run `mklink /J "<extensions folder>\word-count" "%CD%"` in a command prompt.

Choose Reload and turn the extension on. Then right-click a message and pick Count Words. Build again and choose Reload whenever you change something.

## Test it

The package `sdktest` starts your backend inside a normal Go test. It speaks the real protocol, so the test finds missing permissions too.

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

Commit and push your changes, including `package-lock.json` and `go.sum`. Add the topic `wailscord-extension` to your repository and push a tag:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The template's action creates the release. [Publishing](/guide/publishing) explains what happens next, and how to keep [several extensions in one repository](/guide/publishing#several-extensions-in-one-repository).
