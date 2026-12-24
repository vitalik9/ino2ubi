//go:build !windows

package main

import (
	"fmt"
	"os"
)

func launch(index string) error { return fmt.Errorf("Windows-only launcher: %s", index) }
func reportError(err error)     { fmt.Fprintln(os.Stderr, err) }
