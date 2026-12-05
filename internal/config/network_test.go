package config

import "testing"

func TestValidateServerPort(t *testing.T) {
	for _, port := range []int{1, 80, 8080, 65535} {
		if err := ValidateServerPort(port); err != nil {
			t.Fatalf("port %d should be valid: %v", port, err)
		}
	}
	for _, port := range []int{-1, 0, 65536} {
		if err := ValidateServerPort(port); err == nil {
			t.Fatalf("port %d should be rejected", port)
		}
	}
}

func TestParseServerPort(t *testing.T) {
	cases := []struct {
		value interface{}
		want  int
		ok    bool
	}{
		{float64(8080), 8080, true},
		{int(80), 80, true},
		{int64(443), 443, true},
		{"8090", 8090, true},
		{" 81 ", 81, true},
		{80.5, 0, false},
		{"abc", 0, false},
		{nil, 0, false},
	}
	for _, tc := range cases {
		got, err := ParseServerPort(tc.value)
		if tc.ok && (err != nil || got != tc.want) {
			t.Fatalf("ParseServerPort(%v) = %d, %v; want %d", tc.value, got, err, tc.want)
		}
		if !tc.ok && err == nil {
			t.Fatalf("ParseServerPort(%v) should fail", tc.value)
		}
	}
}

func TestNormalizeServerDomain(t *testing.T) {
	cases := []struct {
		raw  string
		want string
		ok   bool
	}{
		{"", "", true},
		{"example.com", "example.com", true},
		{"Blog.Example.COM", "blog.example.com", true},
		{"https://example.com/path?x=1", "example.com", true},
		{"http://localhost:8080", "localhost", true},
		{"блог.пример.рф", "блог.пример.рф", true},
		{"example.com.", "example.com", true},
		{"bad domain.com", "", false},
		{"example..com", "", false},
		{"-example.com", "", false},
		{"example.com:8080", "", false},
	}
	for _, tc := range cases {
		got, err := NormalizeServerDomain(tc.raw)
		if tc.ok && (err != nil || got != tc.want) {
			t.Fatalf("NormalizeServerDomain(%q) = %q, %v; want %q", tc.raw, got, err, tc.want)
		}
		if !tc.ok && err == nil {
			t.Fatalf("NormalizeServerDomain(%q) should fail", tc.raw)
		}
	}
}
