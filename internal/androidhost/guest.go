package androidhost

import (
	"errors"
	"strings"
	"sync"
	"time"
)

type GuestOptions struct {
	Base       string `json:"base"`
	HTML       string `json:"html"`
	Document   string `json:"document"`
	Rules      string `json:"rules"`
	Fullscreen bool   `json:"fullscreen"`
}

type Guest struct {
	id      int
	receive func(message string)
}

var (
	guestMu sync.Mutex
	guestID int
	guests  = map[int]*Guest{}
)

const guestTimeout = 20 * time.Second

func OpenGuest(options GuestOptions, script string, receive func(message string)) (*Guest, error) {
	ready := make(chan bool, 2)
	g := &Guest{receive: func(message string) {
		switch message {
		case "wrapper":
			ready <- true
			return
		case "failed":
			ready <- false
		}
		receive(message)
	}}
	guestMu.Lock()
	guestID++
	g.id = guestID
	guests[g.id] = g
	guestMu.Unlock()
	err := call("guestOpen", struct {
		ID int `json:"id"`
		GuestOptions
	}{g.id, options}, nil)
	if err == nil {
		select {
		case ok := <-ready:
			if !ok {
				err = errors.New("the embedded page did not load")
			}
		case <-time.After(guestTimeout):
			err = errors.New("the embedded page took too long")
		}
	}
	if err == nil {
		err = g.Run(script)
	}
	if err != nil {
		g.Close()
		return nil, err
	}
	return g, nil
}

func (g *Guest) Run(script string) error {
	var out struct {
		Value string `json:"value"`
	}
	if err := call("guestEvaluate", map[string]any{"id": g.id, "script": script}, &out); err != nil {
		return err
	}
	if strings.TrimSpace(out.Value) != "true" {
		return errors.New("the embedded page refused a command")
	}
	return nil
}

func (g *Guest) Layout(left, top, width, height float64, visible bool) error {
	return call("guestLayout", map[string]any{
		"id": g.id, "left": left, "top": top, "width": width, "height": height, "visible": visible,
	}, nil)
}

func (g *Guest) Close() {
	guestMu.Lock()
	delete(guests, g.id)
	guestMu.Unlock()
	_ = call("guestClose", map[string]int{"id": g.id}, nil)
}

func receiveGuest(id int, message string) {
	guestMu.Lock()
	g := guests[id]
	guestMu.Unlock()
	if g != nil {
		g.receive(message)
	}
}
