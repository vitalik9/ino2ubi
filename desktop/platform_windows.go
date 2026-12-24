package main

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func fileURL(path string) string {
	p := filepath.ToSlash(path)
	if strings.HasPrefix(p, "//") {
		parts := strings.SplitN(strings.TrimPrefix(p, "//"), "/", 2)
		if len(parts) == 2 {
			return (&url.URL{Scheme: "file", Host: parts[0], Path: "/" + parts[1]}).String()
		}
	}
	return (&url.URL{Scheme: "file", Path: "/" + p}).String()
}
func launch(index string) error {
	// Prefer app-mode windows of browsers already installed on this computer.
	for _, root := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("ProgramW6432"), os.Getenv("LOCALAPPDATA")} {
		if root == "" {
			continue
		}
		for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			browser := filepath.Join(root, rel)
			if st, err := os.Stat(browser); err != nil || st.IsDir() {
				continue
			}
			cmd := exec.Command(browser, "--app="+fileURL(index))
			if err := cmd.Start(); err == nil {
				_ = cmd.Process.Release()
				return nil
			}
		}
	}
	// If neither browser is present, use the Windows HTML-file association.
	shell := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW")
	verb, _ := syscall.UTF16PtrFromString("open")
	target, err := syscall.UTF16PtrFromString(index)
	if err != nil {
		return err
	}
	r, _, _ := shell.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(target)), 0, 0, 1)
	if r <= 32 {
		return fmt.Errorf("Windows не смог открыть HTML-файл (код %d). Установите Microsoft Edge или Google Chrome.", r)
	}
	return nil
}
func reportError(err error) {
	msg, _ := syscall.UTF16PtrFromString("Не удалось запустить INO2UBI 2.24.1:\n" + err.Error())
	title, _ := syscall.UTF16PtrFromString("INO2UBI 2.24.1")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x10)
}
