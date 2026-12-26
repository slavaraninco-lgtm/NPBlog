package main

import (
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
