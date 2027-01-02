package main

import (
	"net"
	"strconv"
	"strings"
	"testing"

	"npblog/internal/config"
)

func TestBuildAutostartURL(t *testing.T) {
	tests := []struct {
		name string
		host string
		port string
		want string
	}{
		{name: "wildcard default port", host: "0.0.0.0", port: "80", want: "http://localhost/"},
		{name: "ipv6 wildcard", host: "::", port: "8080", want: "http://localhost:8080/"},
		{name: "custom host and port", host: "127.0.0.1", port: "8080", want: "http://127.0.0.1:8080/"},
		{name: "ipv6 loopback", host: "::1", port: "80", want: "http://[::1]/"},
		{name: "empty port", host: "localhost", port: "", want: "http://localhost/"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			cfg := &config.AppConfig{Host: tc.host, Port: tc.port}
			if got := buildAutostartURL(cfg); got != tc.want {
				t.Fatalf("buildAutostartURL(%q, %q) = %q, want %q", tc.host, tc.port, got, tc.want)
			}
		})
	}
}

func TestFallbackPortCandidates(t *testing.T) {
	candidates := fallbackPortCandidates(80, "80")
	if len(candidates) == 0 || candidates[0] != 8080 {
		t.Fatalf("expected first fallback candidate 8080, got %v", candidates)
	}
	for _, p := range candidates[:len(candidates)-1] {
		if p == 80 {
			t.Fatalf("requested privileged port 80 must not be retried as fallback: %v", candidates)
		}
	}
	if candidates[len(candidates)-1] != 0 {
		t.Fatalf("expected ephemeral port 0 as last fallback candidate, got %v", candidates)
	}

	custom := fallbackPortCandidates(9000, "8081")
	if custom[0] != 8081 {
		t.Fatalf("expected configured fallback port first, got %v", custom)
	}
	for _, p := range custom {
		if p == 9000 {
			t.Fatalf("requested port must not be in fallback candidates: %v", custom)
		}
	}
}

func TestListenOnFallbackPort(t *testing.T) {
	tmp, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("failed to reserve test port: %v", err)
	}
	freePort := tmp.Addr().(*net.TCPAddr).Port
	_ = tmp.Close()

	cfg := &config.AppConfig{Host: "127.0.0.1", FallbackPort: strconv.Itoa(freePort)}
	ln, addr, port, err := listenOnFallbackPort(cfg, 80)
	if err != nil {
		t.Fatalf("listenOnFallbackPort failed: %v", err)
	}
	defer ln.Close()
	if port != freePort || !strings.Contains(addr, strconv.Itoa(freePort)) {
		t.Fatalf("expected fallback port %d, got port=%d addr=%s", freePort, port, addr)
	}
}
