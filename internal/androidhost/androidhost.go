package androidhost

import (
	"encoding/json"
	"sync"
	"sync/atomic"
)

type Device struct {
	Languages []string `json:"languages"`
	Timezone  string   `json:"timezone"`
	OSVersion string   `json:"osVersion"`
	SDK       string   `json:"sdk"`
	Device    string   `json:"device"`
	Model     string   `json:"model"`
	Files     string   `json:"files"`
	Cache     string   `json:"cache"`
}

func ReadDevice() (Device, error) {
	var d Device
	return d, call("device", struct{}{}, &d)
}

func SecretGet(key string) (string, bool, error) {
	var out struct {
		Found bool   `json:"found"`
		Value string `json:"value"`
	}
	err := call("secretGet", map[string]string{"key": key}, &out)
	return out.Value, out.Found, err
}

func SecretSet(key, value string) error {
	return call("secretSet", map[string]string{"key": key, "value": value}, nil)
}

func SecretDelete(key string) error { return call("secretDelete", map[string]string{"key": key}, nil) }

func OpenURL(url string) error { return call("openURL", map[string]string{"url": url}, nil) }

func CreateDocument(name, mime string) (string, error) {
	var out struct {
		URI string `json:"uri"`
	}
	err := call("createDocument", map[string]string{"name": name, "mime": mime}, &out)
	return out.URI, err
}

func ChooseFolder() (string, error) {
	var out struct {
		URI string `json:"uri"`
	}
	err := call("chooseFolder", struct{}{}, &out)
	return out.URI, err
}

func CreateInFolder(folder, name, mime string) (string, error) {
	var out struct {
		URI string `json:"uri"`
	}
	err := call("createInFolder", map[string]string{"folder": folder, "name": name, "mime": mime}, &out)
	return out.URI, err
}

func WriteDocument(uri, path string) error {
	return call("writeDocument", map[string]string{"uri": uri, "path": path}, nil)
}

func DeleteDocument(uri string) error {
	return call("deleteDocument", map[string]string{"uri": uri}, nil)
}

type Notification struct {
	ID           string            `json:"id"`
	Thread       string            `json:"thread"`
	Message      string            `json:"message"`
	Title        string            `json:"title"`
	Conversation string            `json:"conversation"`
	Channel      string            `json:"channel"`
	Background   bool              `json:"background"`
	Body         string            `json:"body"`
	Icon         string            `json:"icon"`
	Silent       bool              `json:"silent"`
	Data         map[string]string `json:"data"`
}

func Notify(n Notification) error { return call("notify", n, nil) }

func CancelNotification(id string) error {
	return call("cancelNotification", map[string]string{"id": id}, nil)
}

func Conversations() (map[string]string, error) {
	var out struct {
		Threads map[string]string `json:"threads"`
	}
	err := call("conversations", struct{}{}, &out)
	return out.Threads, err
}

func EndReply(thread string, sent bool) error {
	return call("endReply", map[string]any{"thread": thread, "sent": sent}, nil)
}

func CancelConversation(thread string) error {
	return call("cancelConversation", map[string]string{"thread": thread}, nil)
}

func NotificationsAllowed(ask bool) (bool, error) {
	var out struct {
		Allowed bool `json:"allowed"`
	}
	err := call("notificationsAllowed", map[string]bool{"ask": ask}, &out)
	return out.Allowed, err
}

type Call struct {
	Title      string `json:"title"`
	Mute       string `json:"mute"`
	Muted      bool   `json:"muted"`
	CanMute    bool   `json:"canMute"`
	Disconnect string `json:"disconnect"`
}

func SetCall(c *Call) error { return call("setCall", map[string]*Call{"call": c}, nil) }

func OpenNotificationSettings() error { return call("notificationSettings", struct{}{}, nil) }

func ClaimLinks(claim bool) error {
	return call("claimLinks", map[string]bool{"claim": claim}, nil)
}

func AllowLocal(url string, allowed bool) error {
	return call("allowLocal", map[string]any{"url": url, "allowed": allowed}, nil)
}

func BlockURLs(filters []string) error {
	return call("blockURLs", map[string]any{"filters": filters}, nil)
}

var pages atomic.Uint64

func Page() uint64 { return pages.Load() }

func Quit() error { return call("quit", struct{}{}, nil) }

type Events struct {
	Link         func(url string)
	Notification func(id string, data map[string]string)
	Active       func(active bool)
	Call         func(action string)
	Action       func(request int, action, text string, data map[string]string)
	Network      func(online bool)
	PushToken    func(token string)
}

type hostEvent struct {
	Type   string            `json:"type"`
	URL    string            `json:"url"`
	ID     string            `json:"id"`
	Data   map[string]string `json:"data"`
	Active bool              `json:"active"`
	Action string            `json:"action"`
	Text   string            `json:"text"`
	Online bool              `json:"online"`
	Token  string            `json:"token"`

	Request int `json:"request"`

	Guest   int    `json:"guest"`
	Message string `json:"message"`
}

var (
	eventMu sync.Mutex
	events  *Events
	early   []hostEvent
)

func Listen(e Events) {
	eventMu.Lock()
	waiting := early
	events, early = &e, nil
	eventMu.Unlock()
	for _, event := range waiting {
		event.deliver(&e)
	}
}

func receive(raw []byte) {
	var event hostEvent
	if json.Unmarshal(raw, &event) != nil {
		return
	}
	switch event.Type {
	case "page":
		pages.Add(1)
		return
	case "guest":
		receiveGuest(event.Guest, event.Message)
		return
	}
	eventMu.Lock()
	e := events
	if e == nil {
		early = append(early, event)
	}
	eventMu.Unlock()
	switch {
	case e == nil:
	case event.Type == "active":
		e.Active(event.Active)
	default:
		go event.deliver(e)
	}
}

func (event hostEvent) deliver(e *Events) {
	switch event.Type {
	case "link":
		e.Link(event.URL)
	case "notification":
		e.Notification(event.ID, event.Data)
	case "active":
		e.Active(event.Active)
	case "call":
		e.Call(event.Action)
	case "action":
		e.Action(event.Request, event.Action, event.Text, event.Data)
	case "network":
		e.Network(event.Online)
	case "pushToken":
		e.PushToken(event.Token)
	}
}
