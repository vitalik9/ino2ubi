package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

//go:embed web.zip
var webArchive []byte

func unpack(root string, data []byte) (string, error) {
	sum := sha256.Sum256(data)
	dest := filepath.Join(root, fmt.Sprintf("2.24.1-%x", sum[:8]))
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	for _, f := range z.File {
		if !fs.ValidPath(f.Name) || strings.ContainsAny(f.Name, "\\:") || !f.Mode().IsRegular() {
			return "", fmt.Errorf("invalid embedded path: %s", f.Name)
		}
		path := filepath.Join(dest, filepath.FromSlash(f.Name))
		r, err := f.Open()
		if err != nil {
			return "", err
		}
		content, err := io.ReadAll(r)
		r.Close()
		if err != nil {
			return "", err
		}
		if old, err := os.ReadFile(path); err == nil && bytes.Equal(old, content) {
			continue
		}
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return "", err
		}
		tmp, err := os.CreateTemp(filepath.Dir(path), ".ino2ubi-")
		if err != nil {
			return "", err
		}
		_, werr := tmp.Write(content)
		cerr := tmp.Close()
		if werr == nil {
			werr = cerr
		}
		if werr == nil {
			werr = os.Rename(tmp.Name(), path)
		}
		if werr != nil {
			os.Remove(tmp.Name())
			return "", werr
		}
	}
	index := filepath.Join(dest, "index.html")
	if _, err := os.Stat(index); err != nil {
		return "", err
	}
	return index, nil
}
func run() error {
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	index, err := unpack(filepath.Join(cache, "INO2UBI"), webArchive)
	if err != nil {
		return err
	}
	return launch(index)
}
func main() {
	if err := run(); err != nil {
		reportError(err)
		os.Exit(1)
	}
}
