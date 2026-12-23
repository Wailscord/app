package app

import (
	"context"
	"errors"
	"net/url"
	"testing"
	"testing/synctest"
	"time"
)

func TestYouTubeParameters(t *testing.T) {
	const id = "a0_B---bZ9k"
	for _, tc := range []struct {
		video      VideoEmbed
		params     string
		fullscreen bool
	}{
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "chat"}, "controls=1", true},
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "chat", Start: 120}, "controls=1&start=120", true},
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "chat", End: 60}, "controls=1&end=60", true},
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "chat", Start: 25, End: 30}, "controls=1&start=25&end=30", true},
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "gallery"}, "controls=1&iv_load_policy=3&mute=1", true},
		{VideoEmbed{Provider: "youtube", VideoID: id, Surface: "changelog"}, "controls=0&fs=0", false},
	} {
		if !tc.video.valid() {
			t.Fatalf("valid player request rejected: %+v", tc.video)
		}
		src, query, fullscreen := tc.video.playerOptions()
		want, _ := url.ParseQuery(tc.params)
		want.Set("enablejsapi", "1")
		want.Set("rel", "0")
		if src != "https://www.youtube-nocookie.com/embed/"+id || query != want.Encode() || fullscreen != tc.fullscreen {
			t.Fatalf("unexpected %s player policy: %s fullscreen=%t", tc.video.Surface, query, fullscreen)
		}
	}
	for _, v := range []VideoEmbed{{VideoID: id}, {Surface: "gallery&start=1", VideoID: id},
		{Surface: "gallery", VideoID: id, Start: 1}, {Surface: "changelog", VideoID: id, End: 10},
		{Surface: "chat", VideoID: id + "?autoplay=1"}, {Surface: "chat", VideoID: "ab/defghijk"}, {Surface: "chat", VideoID: id[:10]},
		{Surface: "chat", VideoID: "https://www.youtube.com/embed/" + id}, {Surface: "chat", VideoID: id, Start: -1},
		{Surface: "chat", VideoID: id, Start: 2, End: -1}, {Surface: "chat", VideoID: id, Start: 10, End: 10},
		{Surface: "chat", VideoID: id, Start: 12, End: 9}} {
		v.Provider = "youtube"
		if v.valid() {
			t.Fatalf("accepted uncontrolled embed: %+v", v)
		}
	}
}

func TestTikTokSinglePost(t *testing.T) {
	const id = "6718335390845095173"
	video := VideoEmbed{Provider: "tiktok", VideoID: id, Surface: "chat"}
	src, query, fullscreen := video.playerOptions()
	if !video.valid() || src != "https://www.tiktok.com/player/v1/"+id || query != "" || !fullscreen {
		t.Fatalf("unexpected video policy: %s %s fullscreen=%t", src, query, fullscreen)
	}
	for _, post := range []string{"", "0", "012", "+1", "-1", "1/2", "1?playlist=2", "1#2", "18446744073709551616", "a0_B---bZ9k"} {
		video.VideoID = post
		if video.valid() {
			t.Fatalf("accepted invalid TikTok post: %q", post)
		}
	}
	for _, v := range []VideoEmbed{
		{Provider: "tiktok", VideoID: id, Surface: "gallery"}, {Provider: "tiktok", VideoID: id, Surface: "changelog"},
		{Provider: "tiktok", VideoID: id, Surface: "chat", Start: 1}, {Provider: "tiktok", VideoID: id, Surface: "chat", End: 10},
		{Provider: "tiktok.com", VideoID: "12345678901", Surface: "chat"}, {VideoID: "12345678901", Surface: "chat"},
	} {
		if v.valid() {
			t.Fatalf("accepted unexpected player surface: %+v", v)
		}
	}
}

func TestVideoEmbedRequiresMainWindow(t *testing.T) {
	s := &AppService{c: &Core{}}
	ctx := t.Context()
	_, start := s.StartVideoEmbed(ctx, 10, "session", VideoEmbed{Provider: "youtube", VideoID: "a0_B---bZ9k", Surface: "chat"}, "document")
	_, next := s.NextVideoEmbedEvent(ctx, "id", "document")
	for _, err := range []error{start, next, s.LayoutVideoEmbed(ctx, "id", MainActivityBounds{}, "document"),
		s.PauseVideoEmbed(ctx, "id", "document"), s.StopVideoEmbed(ctx, "id", "document")} {
		if !errors.Is(err, errNoApp) {
			t.Fatalf("unbound player request: %v", err)
		}
	}
}

func testVideoEmbedHost(t *testing.T, owner *paymentSDKHosts, document *paymentSDKDocument, id string) *videoEmbedHost {
	t.Helper()
	lease := testPaymentLease(owner, id, func() bool { return true })
	lease.document = document
	h := &videoEmbedHost{lease: lease, events: make(chan string, 8), claimed: make(chan struct{})}
	h.ctx, lease.cancelStartup = context.WithCancel(t.Context())
	lease.videoEmbed = h
	if !owner.track(lease) {
		t.Fatal("could not start player")
	}
	return h
}

func TestVideoEmbedReplacementAndNavigation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var hosts paymentSDKHosts
		document := testPaymentDocument(t, &hosts, 1)
		pending := testVideoEmbedHost(t, &hosts, document, "pending")
		running := testVideoEmbedHost(t, &hosts, document, "running")
		if pending.ctx.Err() == nil || hosts.add(pending.lease) || !hosts.add(running.lease) {
			t.Fatal("an obsolete player could finish starting")
		}
		closed := make(chan struct{})
		running.lease.attachNative(func() <-chan struct{} { close(closed); return closed }, nil)
		latest := testVideoEmbedHost(t, &hosts, document, "latest")
		synctest.Wait()
		select {
		case <-closed:
		default:
			t.Fatal("playing video survived replacement")
		}
		if !hosts.add(latest.lease) || hosts.get("running") != nil || !latest.lease.valid() {
			t.Fatal("late teardown affected new player")
		}
		testPaymentDocument(t, &hosts, 2)
		if latest.ctx.Err() == nil || latest.lease.valid() || hosts.get("latest") != nil {
			t.Fatal("navigation left a live player")
		}
	})
}

func TestVideoEmbedOrphanAndFailedPlayer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var hosts paymentSDKHosts
		document := testPaymentDocument(t, &hosts, 1)
		orphan := testVideoEmbedHost(t, &hosts, document, "orphan")
		if !hosts.add(orphan.lease) {
			t.Fatal("no pending player")
		}
		go orphan.awaitClaim()
		time.Sleep(16 * time.Second)
		synctest.Wait()
		if orphan.lease.valid() || hosts.get("orphan") != nil {
			t.Fatal("unclaimed view survived canceled startup")
		}
		active := testVideoEmbedHost(t, &hosts, document, "active")
		if !hosts.add(active.lease) {
			t.Fatal("could not claim new player")
		}
		close(active.claimed)
		go active.awaitClaim()
		time.Sleep(time.Minute)
		if !active.lease.valid() {
			t.Fatal("claimed video expired")
		}
		active.receive("failed")
		synctest.Wait()
		if active.ctx.Err() == nil || hosts.get("active") != nil {
			t.Fatal("failed playback retained authority")
		}
	})
}
