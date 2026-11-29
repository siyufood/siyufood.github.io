//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

const (
	appURL   = "https://siyufood.github.io/"
	appTitle = "思雨ERP"
)

var user32 = syscall.NewLazyDLL("user32.dll")

func messageBox(text string) {
	p := user32.NewProc("MessageBoxW")
	textPtr, _ := syscall.UTF16PtrFromString(text)
	titlePtr, _ := syscall.UTF16PtrFromString(appTitle)
	p.Call(0, uintptr(unsafe.Pointer(textPtr)), uintptr(unsafe.Pointer(titlePtr)), 0x40)
}

func profileDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base, _ = os.UserConfigDir()
	}
	dir := filepath.Join(base, "SiyuERP", "browser")
	_ = os.MkdirAll(dir, 0755)
	return dir
}

func candidates() []string {
	var list []string
	add := func(root, rel string) {
		if root == "" {
			return
		}
		p := filepath.Join(root, rel)
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			list = append(list, p)
		}
	}
	// Microsoft Edge（Windows 10/11 系统自带）
	add(os.Getenv("ProgramFiles(x86)"), `Microsoft\Edge\Application\msedge.exe`)
	add(os.Getenv("ProgramFiles"), `Microsoft\Edge\Application\msedge.exe`)
	add(os.Getenv("LOCALAPPDATA"), `Microsoft\Edge\Application\msedge.exe`)
	// Google Chrome
	add(os.Getenv("ProgramFiles"), `Google\Chrome\Application\chrome.exe`)
	add(os.Getenv("ProgramFiles(x86)"), `Google\Chrome\Application\chrome.exe`)
	add(os.Getenv("LOCALAPPDATA"), `Google\Chrome\Application\chrome.exe`)
	return list
}

func main() {
	fullscreen := false
	for _, a := range os.Args[1:] {
		if strings.EqualFold(a, "--fullscreen") || strings.EqualFold(a, "/fullscreen") {
			fullscreen = true
		}
	}

	for _, exe := range candidates() {
		args := []string{
			"--app=" + appURL,
			"--user-data-dir=" + profileDir(),
			"--no-first-run",
			"--no-default-browser-check",
		}
		if fullscreen {
			args = append(args, "--start-fullscreen")
		} else {
			args = append(args, "--start-maximized")
		}

		cmd := exec.Command(exe, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		if err := cmd.Start(); err == nil {
			return
		}
	}

	// 没有 Edge/Chrome 时，交给系统默认浏览器
	if err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", appURL).Start(); err != nil {
		messageBox("未能启动「" + appTitle + "」。\n请手动打开浏览器访问：\n" + appURL)
	}
}
