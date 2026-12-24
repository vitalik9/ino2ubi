package main

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestEmbeddedAssets(t *testing.T) {
	root := t.TempDir()
	index, err := unpack(root, webArchive)
	if err != nil {
		t.Fatal(err)
	}
	archive, err := zip.NewReader(bytes.NewReader(webArchive), int64(len(webArchive)))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range archive.File {
		r, e := f.Open()
		if e != nil {
			t.Fatal(e)
		}
		want, e := io.ReadAll(r)
		r.Close()
		if e != nil {
			t.Fatal(e)
		}
		got, e := os.ReadFile(filepath.Join(filepath.Dir(index), filepath.FromSlash(f.Name)))
		if e != nil || !bytes.Equal(want, got) {
			t.Fatalf("asset mismatch: %s", f.Name)
		}
	}
	original, err := os.ReadFile(index)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(index, []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	index2, err := unpack(root, webArchive)
	if err != nil || index2 != index {
		t.Fatal(index2, err)
	}
	fixed, err := os.ReadFile(index2)
	if err != nil || !bytes.Equal(fixed, original) {
		t.Fatal("index repair failed", err)
	}
}
func TestRejectTraversal(t *testing.T) {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	f, _ := w.Create("../escape")
	f.Write([]byte("x"))
	w.Close()
	if _, err := unpack(t.TempDir(), b.Bytes()); err == nil {
		t.Fatal("accepted unsafe path")
	}
}
