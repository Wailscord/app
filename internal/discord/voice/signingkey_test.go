package voice

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"log/slog"
	"testing"

	"github.com/disgoorg/godave"
	dave "github.com/thomas-vilte/dave-go/session"
	"github.com/thomas-vilte/mls-go/ciphersuite"
	"github.com/thomas-vilte/mls-go/keypackages"
)

type packageSink struct {
	keys *dave.Session
	key  *ecdsa.PrivateKey
	sent [][]byte
	err  error
}

func (p *packageSink) SendMLSKeyPackage(data []byte) error {
	p.err = signPackage(p.keys, p.key, data)
	p.sent = append(p.sent, bytes.Clone(data))
	return p.err
}
func (*packageSink) SendMLSCommitWelcome([]byte) error     { return nil }
func (*packageSink) SendReadyForTransition(uint16) error   { return nil }
func (*packageSink) SendInvalidCommitWelcome(uint16) error { return nil }

func TestSigningKeySurvivesReset(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	sink := &packageSink{key: key}
	sink.keys = dave.New(godave.UserID("42"), sink, dave.WithLogger(slog.New(slog.DiscardHandler)))
	sink.keys.OnSelectProtocolAck(1)
	sink.keys.OnSelectProtocolAck(1)
	if sink.err != nil || len(sink.sent) != 2 || bytes.Equal(sink.sent[0], sink.sent[1]) {
		t.Fatalf("sent %d packages, err %v", len(sink.sent), sink.err)
	}
	signed, err := SignKey(key, "login")
	if err != nil {
		t.Fatal(err)
	}
	for _, data := range sink.sent {
		pkg, err := keypackages.UnmarshalKeyPackage(data)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(pkg.LeafNode.SignatureKeyBytes, signed.Key) {
			t.Error("the package carries a different key")
		}
		if err := pkg.Verify(ciphersuite.MLS128DHKEMP256); err != nil {
			t.Errorf("package signature: %v", err)
		}
	}
}
