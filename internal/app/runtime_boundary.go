package app

import (
	"context"
	"net/http"
	"strings"
)

const clientHeader = "x-wails-client-id"

type clientKey struct{}

func callingDocument(ctx context.Context) string {
	id, _ := ctx.Value(clientKey{}).(string)
	return id
}

func documentRequest(r *http.Request) *http.Request {
	id := r.Header.Get(clientHeader)
	if id == "" {
		return nil
	}
	return r.WithContext(context.WithValue(r.Context(), clientKey{}, id))
}

func canonicalRuntimeRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if nativeWailsScheme && (r.Host != "localhost" || r.URL.User != nil) {
			http.Error(w, "noncanonical native request", http.StatusForbidden)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/wails/") {
			requestPath, _, _ := strings.Cut(r.RequestURI, "?")
			if requestPath != r.URL.Path {
				http.Error(w, "noncanonical runtime request", http.StatusForbidden)
				return
			}
			if requiresDocumentID && requestPath == "/wails/runtime" {
				if r = documentRequest(r); r == nil {
					http.Error(w, "runtime request without a document", http.StatusForbidden)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}
