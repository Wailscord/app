package androidhost

type javaNetwork struct{}

func (javaNetwork) Open(r NetworkRequest) error { return call("networkOpen", r, nil) }

func (javaNetwork) Read(id int64, p []byte) int { return readNetwork(id, p) }

func (javaNetwork) Send(id int64, data []byte, binary bool) bool {
	return sendNetwork(id, data, binary)
}

func (javaNetwork) Shut(id int64, code int, reason string) error {
	return call("networkShut", map[string]any{"id": id, "code": code, "reason": reason}, nil)
}

func (javaNetwork) Cancel(id int64) { _ = call("networkCancel", map[string]int64{"id": id}, nil) }
